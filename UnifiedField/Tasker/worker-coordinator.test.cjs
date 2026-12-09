'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createWorkerCoordinator } = require('./worker-coordinator.cjs');

function fixture(options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-worker-protocol-'));
  let clock = 1_800_000_000_000;
  const create = () => createWorkerCoordinator({
    ledgerPath: path.join(dir, 'coordinator'),
    taskTypes: ['test.echo', 'test.transform'],
    now: () => clock,
    ...options
  });
  return { dir, create, advance(ms) { clock += ms; }, cleanup() { fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('worker registration issues a one-time token and rejects non-allowlisted capabilities', () => {
  const f = fixture();
  try {
    const coordinator = f.create();
    assert.throws(() => coordinator.register({ name: 'bad', capabilities: ['shell.exec'] }), /worker_capability_not_allowlisted/);
    const registered = coordinator.register({ name: 'Windows local worker', capabilities: ['test.echo'] });
    assert.match(registered.token, /^[A-Za-z0-9_-]{40,}$/);
    assert.equal('tokenHash' in registered.worker, false);
    assert.equal(coordinator.listWorkers()[0].id, registered.worker.id);
  } finally { f.cleanup(); }
});

test('lease claim is exclusive, worker-authenticated, and receipt is idempotently single-use', () => {
  const f = fixture();
  try {
    const c = f.create();
    const { worker, token } = c.register({ name: 'worker-a', capabilities: ['test.echo'] });
    assert.throws(() => c.claim(worker.id, 'wrong-token'), /worker_unauthorized/);
    const task = c.enqueue({ type: 'test.echo', payload: { value: 'hello' } });
    const assignment = c.claim(worker.id, token, { leaseMs: 10_000 });
    assert.equal(assignment.task.id, task.id);
    assert.equal(assignment.task.idempotencyKey, task.idempotencyKey);
    assert.equal(assignment.task.state, 'leased');
    assert.throws(() => c.claim(worker.id, token), /worker_already_has_active_lease/);
    const completed = c.receipt(worker.id, token, { leaseId: assignment.lease.id, status: 'succeeded', result: { echoed: 'hello' } });
    assert.equal(completed.state, 'completed');
    assert.deepEqual(completed.result, { echoed: 'hello' });
    assert.throws(() => c.receipt(worker.id, token, { leaseId: assignment.lease.id, status: 'succeeded' }), /lease_not_active_for_worker/);
  } finally { f.cleanup(); }
});

test('expired lease is requeued, survives coordinator restart, and receives a fresh lease', () => {
  const f = fixture();
  try {
    let c = f.create();
    const { worker, token } = c.register({ name: 'recoverable', capabilities: ['test.transform'] });
    const task = c.enqueue({ type: 'test.transform', payload: { input: 'x' }, maxAttempts: 3 });
    const first = c.claim(worker.id, token, { leaseMs: 5_000 });
    assert.equal(first.task.id, task.id);
    f.advance(5_001);
    c = f.create();
    assert.equal(c.listTasks()[0].state, 'pending');
    const second = c.claim(worker.id, token, { leaseMs: 5_000 });
    assert.ok(second);
    assert.notEqual(second.lease.id, first.lease.id);
    assert.equal(second.task.attempts, 2);
    assert.equal(second.task.idempotencyKey, first.task.idempotencyKey);
    assert.ok(c.listAudit().some(event => event.type === 'worker_lease_expired'));
  } finally { f.cleanup(); }
});

test('worker failure retries within the configured attempt bound', () => {
  const f = fixture();
  try {
    const c = f.create();
    const { worker, token } = c.register({ name: 'retry-worker', capabilities: ['test.echo'] });
    const task = c.enqueue({ type: 'test.echo', payload: {}, maxAttempts: 1 });
    const lease = c.claim(worker.id, token);
    const failed = c.receipt(worker.id, token, { leaseId: lease.lease.id, status: 'failed', error: 'Bearer super-secret password=hunter2' });
    assert.equal(failed.id, task.id);
    assert.equal(failed.lastError.includes('super-secret'), false);
    assert.equal(failed.lastError.includes('hunter2'), false);
    assert.equal(failed.state, 'failed');
  } finally { f.cleanup(); }
});

test('payloads reject secret-bearing fields and unknown task types', () => {
  const f = fixture();
  try {
    const c = f.create();
    assert.throws(() => c.enqueue({ type: 'shell.exec', payload: {} }), /worker_task_type_not_allowlisted/);
    assert.throws(() => c.enqueue({ type: 'test.echo', payload: { api_key: 'do-not-store' } }), /contains_secret_field/);
  } finally { f.cleanup(); }
});

test('stale workers cannot claim new work until they heartbeat again', () => {
  const f = fixture();
  try {
    const c = f.create();
    const { worker, token } = c.register({ name: 'stale-worker', capabilities: ['test.echo'] });
    c.enqueue({ type: 'test.echo', payload: {} });
    f.advance(60_001);
    assert.equal(c.listWorkers()[0].status, 'stale');
    assert.throws(() => c.claim(worker.id, token), /worker_heartbeat_stale/);
    c.heartbeat(worker.id, token);
    assert.equal(c.listWorkers()[0].status, 'online');
    assert.ok(c.claim(worker.id, token));
  } finally { f.cleanup(); }
});
