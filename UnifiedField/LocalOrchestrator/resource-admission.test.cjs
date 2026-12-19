'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createResourceAdmission, createHostMetricsReader } = require('./resource-admission.cjs');

function make(metrics, overrides = {}) {
  let current = metrics;
  const admission = createResourceAdmission({
    readMetrics: () => current,
    ...overrides
  });
  return { admission, setMetrics(value) { current = value; } };
}
const healthy = now => ({ sampledAtMs: now, cpuLoadRatio: 0.2, memoryUsedPercent: 40 });

test('admits only when capacity and fresh host metrics are within budget', () => {
  const now = 10000, { admission } = make(healthy(now));
  assert.deepEqual(admission.evaluateClaim({ activeTasks: 9, queuedTasks: 1, now }), {
    allowed: true, reason: 'admitted', metricsAgeMs: 0
  });
});

test('hard active-task ceiling is enforced independently of healthy metrics', () => {
  const now = 10000, { admission } = make(healthy(now));
  assert.equal(admission.evaluateClaim({ activeTasks: 10, queuedTasks: 2, now }).reason, 'active_task_limit_reached');
});

test('queue capacity rejects overflow before accepting another task', () => {
  const { admission } = make(healthy(10000), { maxQueuedTasks: 3 });
  assert.equal(admission.evaluateEnqueue({ queuedTasks: 2 }).allowed, true);
  assert.equal(admission.evaluateEnqueue({ queuedTasks: 3 }).reason, 'queue_capacity_reached');
});

test('missing, malformed, and throwing metrics fail closed', () => {
  const now = 10000;
  for (const metrics of [null, {}, { sampledAtMs: now, cpuLoadRatio: NaN, memoryUsedPercent: 20 }]) {
    const { admission } = make(metrics);
    assert.equal(admission.evaluateClaim({ activeTasks: 0, queuedTasks: 1, now }).allowed, false);
  }
  const broken = createResourceAdmission({ readMetrics() { throw new Error('metrics_down'); } });
  assert.equal(broken.evaluateClaim({ activeTasks: 0, queuedTasks: 1, now }).reason, 'resource_metrics_unavailable');
});

test('stale and future-dated metrics abstain instead of admitting work', () => {
  const now = 10000;
  const stale = make(healthy(now - 5001)).admission;
  const future = make(healthy(now + 2000)).admission;
  assert.equal(stale.evaluateClaim({ activeTasks: 0, queuedTasks: 1, now }).reason, 'resource_metrics_stale');
  assert.equal(future.evaluateClaim({ activeTasks: 0, queuedTasks: 1, now }).reason, 'resource_metrics_from_future');
});

test('CPU and memory pressure independently deny claims', () => {
  const now = 10000;
  assert.equal(make({ sampledAtMs: now, cpuLoadRatio: 0.85, memoryUsedPercent: 20 }).admission
    .evaluateClaim({ activeTasks: 0, queuedTasks: 1, now }).reason, 'cpu_load_limit_reached');
  assert.equal(make({ sampledAtMs: now, cpuLoadRatio: 0.2, memoryUsedPercent: 85 }).admission
    .evaluateClaim({ activeTasks: 0, queuedTasks: 1, now }).reason, 'memory_limit_reached');
});

test('invalid policy values are rejected at construction', () => {
  assert.throws(() => createResourceAdmission({ readMetrics() {}, maxActiveTasks: 0 }), /maxActiveTasks_invalid/);
  assert.throws(() => createResourceAdmission({ readMetrics() {}, maxMemoryUsedPercent: 100 }), /maxMemoryUsedPercent_invalid/);
});

test('Windows host metrics wait for a CPU delta window and then report measured utilization', () => {
  let now = 1000;
  let cpu = { user: 100, nice: 0, sys: 100, idle: 800, irq: 0 };
  const reader = createHostMetricsReader({
    platform: () => 'win32',
    cpus: () => [{ times: cpu }],
    now: () => now,
    totalmem: () => 1000,
    freemem: () => 400
  });
  assert.equal(reader(), null, 'first sample must abstain without a delta');
  now += 250;
  cpu = { user: 150, nice: 0, sys: 120, idle: 830, irq: 0 };
  const metrics = reader();
  assert.equal(metrics.sampledAtMs, now);
  assert.equal(metrics.cpuLoadRatio, 0.7);
  assert.equal(metrics.memoryUsedPercent, 60);
});
