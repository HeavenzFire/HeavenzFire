'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createWorkerLeaseRegistry } = require('./worker-lease-registry.cjs');
const { createResourceAdmission } = require('./resource-admission.cjs');

function setup({ metrics, maxActiveTasks = 10, maxQueuedTasks = 10 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-admission-registry-'));
  let now = 100000;
  let currentMetrics = metrics === undefined
    ? { sampledAtMs: now, cpuLoadRatio: 0.2, memoryUsedPercent: 40 }
    : metrics;
  const admission = createResourceAdmission({
    maxActiveTasks, maxQueuedTasks, readMetrics: () => currentMetrics
  });
  const registry = createWorkerLeaseRegistry({
    eventLogPath: path.join(dir, 'events.jsonl'),
    leaseMs: 5000, workerStaleMs: 15000, now: () => now, admission
  });
  registry.registerWorker({ workerId: 'worker-a', role: 'worker' });
  registry.registerWorker({ workerId: 'worker-b', role: 'worker' });
  return {
    dir, registry,
    setMetrics(value) { currentMetrics = value; },
    advance(ms) { now += ms; currentMetrics = currentMetrics && { ...currentMetrics, sampledAtMs: currentMetrics.sampledAtMs }; },
    time() { return now; },
    cleanup() { fs.rmSync(dir, { recursive: true, force: true }); }
  };
}

test('registry denies claims when metrics are missing and recovers only after fresh metrics return', () => {
  const s = setup({ metrics: null });
  try {
    s.registry.enqueueTask({ taskId: 'task-a', goal: 'bounded work' });
    assert.equal(s.registry.claimTask({ workerId: 'worker-a' }).reason, 'resource_metrics_unknown');
    s.setMetrics({ sampledAtMs: s.time(), cpuLoadRatio: 0.2, memoryUsedPercent: 40 });
    assert.equal(s.registry.claimTask({ workerId: 'worker-a' }).task.taskId, 'task-a');
  } finally { s.cleanup(); }
});

test('registry denies stale resource metrics rather than treating unknown as spare capacity', () => {
  const s = setup({ metrics: { sampledAtMs: 1, cpuLoadRatio: 0.1, memoryUsedPercent: 20 } });
  try {
    s.registry.enqueueTask({ taskId: 'task-stale', goal: 'stale metrics' });
    assert.equal(s.registry.claimTask({ workerId: 'worker-a' }).reason, 'resource_metrics_stale');
  } finally { s.cleanup(); }
});

test('lease claims enforce a shared active-task ceiling across workers', () => {
  const s = setup({ maxActiveTasks: 1 });
  try {
    s.registry.enqueueTask({ taskId: 'task-1', goal: 'first' });
    s.registry.enqueueTask({ taskId: 'task-2', goal: 'second' });
    assert.equal(s.registry.claimTask({ workerId: 'worker-a' }).task.taskId, 'task-1');
    assert.equal(s.registry.claimTask({ workerId: 'worker-b' }).reason, 'active_task_limit_reached');
    assert.equal(s.registry.snapshot().counts.leasedTasks, 1);
  } finally { s.cleanup(); }
});

test('registry rejects queue overflow without silently accepting the task', () => {
  const s = setup({ maxQueuedTasks: 1 });
  try {
    assert.equal(s.registry.enqueueTask({ taskId: 'task-1', goal: 'first' }).ok, true);
    const overflow = s.registry.enqueueTask({ taskId: 'task-2', goal: 'second' });
    assert.equal(overflow.ok, false);
    assert.equal(overflow.reason, 'queue_capacity_reached');
    assert.equal(s.registry.snapshot().counts.queuedTasks, 1);
  } finally { s.cleanup(); }
});

test('resource pressure blocks new leases even when worker and task are otherwise eligible', () => {
  const s = setup({ metrics: { sampledAtMs: 100000, cpuLoadRatio: 0.95, memoryUsedPercent: 30 } });
  try {
    s.registry.enqueueTask({ taskId: 'task-pressure', goal: 'pressure test' });
    assert.equal(s.registry.claimTask({ workerId: 'worker-a' }).reason, 'cpu_load_limit_reached');
    assert.equal(s.registry.snapshot().counts.leasedTasks, 0);
  } finally { s.cleanup(); }
});

test('lease registry cannot be constructed with admission explicitly disabled', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-admission-required-'));
  try {
    assert.throws(() => createWorkerLeaseRegistry({
      eventLogPath: path.join(dir, 'events.jsonl'),
      admission: null
    }), /resource_admission_required/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('admission preserves deterministic priority order without starving queued work', () => {
  const s = setup({ maxActiveTasks: 1 });
  try {
    s.registry.enqueueTask({ taskId: 'task-low', goal: 'lower priority', priority: 0 });
    s.registry.enqueueTask({ taskId: 'task-high', goal: 'higher priority', priority: 10 });
    const first = s.registry.claimTask({ workerId: 'worker-a' });
    assert.equal(first.task.taskId, 'task-high');
    s.registry.completeTask({
      workerId: 'worker-a', taskId: 'task-high', leaseToken: first.leaseToken,
      outputSha256: 'a'.repeat(64)
    });
    const second = s.registry.claimTask({ workerId: 'worker-b' });
    assert.equal(second.task.taskId, 'task-low');
  } finally { s.cleanup(); }
});
