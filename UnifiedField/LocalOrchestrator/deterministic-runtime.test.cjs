'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  RNG_ALGORITHM, createDeterministicRng, createSeedRegistry,
  createLogicalClock, createDeterministicScheduler
} = require('./deterministic-runtime.cjs');

function makeTrace(seed, workerCount = 10, taskCount = 100) {
  const clock = createLogicalClock(100);
  const scheduler = createDeterministicScheduler({ runId: 'replay-001', seed, clock, leaseTicks: 7 });
  for (let i = 0; i < workerCount; i++) scheduler.registerWorker('worker-' + String(i).padStart(4, '0'));
  for (let i = 0; i < taskCount; i++) scheduler.enqueueTask({ taskId: 'task-' + String(i).padStart(5, '0'), priority: i % 5 });
  let remaining = taskCount;
  while (remaining) {
    let progress = false;
    for (let i = 0; i < workerCount; i++) {
      const workerId = 'worker-' + String(i).padStart(4, '0');
      const lease = scheduler.claim(workerId);
      if (lease) { scheduler.complete(workerId, lease.taskId); remaining--; progress = true; }
    }
    if (!progress) throw new Error('scheduler_stalled');
  }
  return scheduler.trace();
}

test('named RNG is deterministic and bounded', () => {
  const a = createDeterministicRng(20261213), b = createDeterministicRng(20261213);
  assert.equal(a.algorithm, RNG_ALGORITHM);
  assert.deepEqual(Array.from({ length: 1000 }, () => a.nextUint32()), Array.from({ length: 1000 }, () => b.nextUint32()));
  const c = createDeterministicRng(20261213);
  for (let i = 0; i < 1000; i++) { const value = c.nextInt(7); assert.ok(value >= 0 && value < 7); }
});

test('seed input is explicit and rejects implicit, fractional, negative, and oversized values', () => {
  for (const seed of [undefined, null, '7', 1.5, -1, 0x100000000, NaN]) assert.throws(() => createDeterministicRng(seed));
  assert.doesNotThrow(() => createDeterministicRng(0));
});

test('same seed and same ordered inputs produce byte-identical assignment traces', () => {
  assert.equal(makeTrace(123456), makeTrace(123456));
});

test('different seeds change deterministic tie-break order without changing task inventory', () => {
  const a = JSON.parse(makeTrace(123456)), b = JSON.parse(makeTrace(654321));
  const aClaims = a.events.filter(e => e.type === 'lease_claimed').map(e => e.taskId);
  const bClaims = b.events.filter(e => e.type === 'lease_claimed').map(e => e.taskId);
  assert.notDeepEqual(aClaims, bClaims);
  assert.equal(aClaims.length, bClaims.length);
});

test('seed registry allows idempotent same-run reservation and rejects reuse across runs', () => {
  const registry = createSeedRegistry();
  const first = registry.reserve('run-a', 77);
  assert.deepEqual(registry.reserve('run-a', 77), first);
  assert.throws(() => registry.reserve('run-b', 77), /seed_reuse_detected/);
  assert.throws(() => registry.reserve('run-a', 78), /run_seed_conflict/);
  assert.throws(() => registry.reserve('../run', 79), /run_id_invalid/);
});

test('logical clock is monotonic and rejects backward or invalid movement', () => {
  const clock = createLogicalClock(5);
  assert.equal(clock.advance(3), 8);
  assert.equal(clock.advanceTo(12), 12);
  assert.throws(() => clock.advanceTo(11), /cannot_move_backwards/);
  assert.throws(() => clock.advance(0), /delta_invalid/);
});

test('lease expiry is deterministic at the exact logical deadline', () => {
  const clock = createLogicalClock(0);
  const scheduler = createDeterministicScheduler({ runId: 'expiry-run', seed: 1, clock, leaseTicks: 5 });
  scheduler.registerWorker('worker-a');
  scheduler.enqueueTask({ taskId: 'task-a' });
  const lease = scheduler.claim('worker-a');
  assert.equal(lease.expiresAt, 5);
  clock.advance(4);
  assert.equal(scheduler.expireLeases(), 0);
  clock.advance(1);
  assert.equal(scheduler.expireLeases(), 1);
  assert.equal(scheduler.snapshot().tasks[0].status, 'queued');
  assert.throws(() => scheduler.heartbeat('worker-a', 'task-a'), /lease_invalid_or_expired/);
  assert.equal(JSON.parse(scheduler.trace()).events.at(-1).type, 'lease_expired');
});

test('task and worker identity collisions are rejected', () => {
  const scheduler = createDeterministicScheduler({ runId: 'collision-run', seed: 2 });
  scheduler.registerWorker('worker-a');
  assert.throws(() => scheduler.registerWorker('worker-a'), /worker_duplicate/);
  scheduler.enqueueTask({ taskId: 'task-a' });
  assert.throws(() => scheduler.enqueueTask({ taskId: 'task-a' }), /task_duplicate/);
});

test('heartbeat extends lease only on a live matching lease', () => {
  const clock = createLogicalClock(10);
  const scheduler = createDeterministicScheduler({ runId: 'heartbeat-run', seed: 3, clock, leaseTicks: 5 });
  scheduler.registerWorker('worker-a');
  scheduler.enqueueTask({ taskId: 'task-a' });
  scheduler.claim('worker-a');
  assert.equal(scheduler.heartbeat('worker-a', 'task-a', 9), 19);
  clock.advanceTo(18);
  scheduler.complete('worker-a', 'task-a');
  assert.equal(scheduler.snapshot().tasks[0].status, 'completed');
});

test('one thousand tasks are completely assigned with ten and one hundred workers', () => {
  for (const workerCount of [10, 100]) {
    const clock = createLogicalClock(0);
    const scheduler = createDeterministicScheduler({ runId: 'scale-' + workerCount, seed: 20261213, clock });
    for (let i = 0; i < workerCount; i++) scheduler.registerWorker('w-' + String(i).padStart(4, '0'));
    for (let i = 0; i < 1000; i++) scheduler.enqueueTask({ taskId: 't-' + String(i).padStart(5, '0'), priority: i % 11 });
    let completed = 0;
    while (completed < 1000) {
      let progress = false;
      for (let i = 0; i < workerCount; i++) {
        const id = 'w-' + String(i).padStart(4, '0'), lease = scheduler.claim(id);
        if (lease) { scheduler.complete(id, lease.taskId); completed++; progress = true; }
      }
      if (!progress) throw new Error('scale_scheduler_stalled');
    }
    assert.equal(scheduler.snapshot().tasks.filter(t => t.status === 'completed').length, 1000);
    assert.equal(JSON.parse(scheduler.trace()).events.filter(e => e.type === 'lease_claimed').length, 1000);
  }
});
