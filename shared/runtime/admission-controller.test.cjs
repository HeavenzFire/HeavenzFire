'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAdmissionController } = require('./admission-controller.cjs');

test('10,000 burst stays bounded and sheds with 429 retry-after', () => {
  const c = createAdmissionController({ maxConcurrent: 1, maxQueue: 256, bucketCapacity: 10000, refillPerSecond: 1 });
  const lease = c.tryAcquire({ service: 'gpt', dot: 'dot-a' });
  assert.equal(lease.admitted, true);
  let shed = 0;
  for (let i = 0; i < 10000; i++) {
    const r = c.tryAcquire({ service: 'gpt', dot: 'dot-a' });
    if (!r.admitted) { shed++; assert.equal(r.status, 429); assert.ok(r.retryAfter >= 1); }
  }
  const q = c.snapshot();
  assert.equal(shed, 10000); assert.equal(q.active, 1); assert.ok(q.queueDepth <= 256);
  lease.release(); lease.release();
  assert.equal(c.snapshot().completed, 1);
});

test('weighted priorities and aging eventually admit LOW work', () => {
  let now = 0;
  const c = createAdmissionController({ clock: () => now, agingMs: 10, maxQueue: 100 });
  c.enqueue({ id: 'low', priority: 'LOW' });
  for (let i = 0; i < 12; i++) c.enqueue({ id: 'critical-' + i, priority: 'CRITICAL' });
  now = 11;
  assert.equal(c.next().id, 'low');
  assert.equal(c.snapshot().queueByPriority.CRITICAL, 12);
});

test('per-service, per-Dot, and quota limits are enforced independently', () => {
  const c = createAdmissionController({ maxConcurrent: 4, serviceLimits: { gemini: 1 }, dotLimits: { 'dot-a': 1 }, quotaLimits: { gemini: 2 } });
  const a = c.tryAcquire({ service: 'gemini', dot: 'dot-a', quotaKey: 'gemini', cost: 2 });
  assert.equal(a.admitted, true);
  assert.equal(c.tryAcquire({ service: 'gemini', dot: 'dot-b' }).admitted, false);
  assert.equal(c.tryAcquire({ service: 'gpt', dot: 'dot-a' }).admitted, false);
  a.release();
  assert.equal(c.tryAcquire({ service: 'gemini', dot: 'dot-c', quotaKey: 'gemini' }).reasons.includes('quota_exhausted'), true);
});

test('decision WAL is fsynced, hash chained, and deterministic on replay', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-admission-'));
  const file = path.join(dir, 'admission.jsonl');
  try {
    const c = createAdmissionController({ journalPath: file, maxConcurrent: 1, bucketCapacity: 1, refillPerSecond: 1 });
    const a = c.tryAcquire({ service: 'gpt', dot: 'dot-a', priority: 'HIGH' });
    const b = c.tryAcquire({ service: 'gpt', dot: 'dot-a', priority: 'LOW' });
    assert.equal(a.admitted, true); assert.equal(b.admitted, false);
    a.release();
    const events = fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
    const replayed = c.replay(events);
    assert.deepEqual(replayed.decisions.map(x => x.type), ['admitted', 'shed']);
    assert.equal(replayed.events, events.length);
    assert.throws(() => c.replay(events.slice(1)), /admission_wal_chain_invalid/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('queue is bounded and reports queue depth and wait p95', () => {
  let now = 0;
  const c = createAdmissionController({ clock: () => now, maxQueue: 2 });
  assert.equal(c.enqueue({ id: 'a', priority: 'NORMAL' }).queued, true);
  assert.equal(c.enqueue({ id: 'b', priority: 'NORMAL' }).queued, true);
  assert.equal(c.enqueue({ id: 'c', priority: 'NORMAL' }).status, 429);
  now = 7; c.next(); c.next();
  assert.equal(c.snapshot().queueDepth, 0);
  assert.equal(c.snapshot().waitP95Ms, 7);
});
