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

test('CRITICAL is admitted into the bounded queue under saturation', () => {
  const c = createAdmissionController({ maxConcurrent: 1, maxQueue: 2 });
  c.enqueue({ id: 'normal-1', priority: 'NORMAL' });
  c.enqueue({ id: 'normal-2', priority: 'NORMAL' });
  const critical = c.enqueue({ id: 'critical', priority: 'CRITICAL' });
  assert.equal(critical.queued, true);
  assert.equal(c.snapshot().queueDepth, 2);
  assert.equal(c.next().id, 'critical');
});

test('weighted scheduling favors higher priority and aging prevents LOW starvation', () => {
  let now = 0;
  const c = createAdmissionController({ clock: () => now, agingMs: 10, maxQueue: 100 });
  c.enqueue({ id: 'low', priority: 'LOW' });
  for (let i = 0; i < 12; i++) c.enqueue({ id: 'critical-' + i, priority: 'CRITICAL' });
  assert.equal(c.next().priority, 'CRITICAL');
  now = 11;
  assert.equal(c.next().id, 'low');
});

test('async admission waits in priority order and releases concurrency exactly once', async () => {
  const c = createAdmissionController({ maxConcurrent: 1, maxQueue: 8, agingMs: 1000 });
  const first = await c.acquire({ service: 'gpt', dot: 'dot-a', priority: 'NORMAL' });
  const low = c.acquire({ service: 'gpt', dot: 'dot-a', priority: 'LOW' });
  const critical = c.acquire({ service: 'gpt', dot: 'dot-a', priority: 'CRITICAL' });
  assert.equal(c.snapshot().queueDepth, 2);
  first.release(); first.release();
  const next = await critical;
  assert.equal(next.admitted, true);
  assert.equal(next.priority, 'CRITICAL');
  next.release();
  const last = await low;
  assert.equal(last.admitted, true);
  last.release();
  assert.equal(c.snapshot().active, 0);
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

test('decision WAL is fsynced, hash chained, and deterministic across restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-admission-'));
  const file = path.join(dir, 'admission.jsonl');
  try {
    const c = createAdmissionController({ journalPath: file, maxConcurrent: 1, bucketCapacity: 2, refillPerSecond: 1 });
    const a = c.tryAcquire({ service: 'gpt', dot: 'dot-a', priority: 'HIGH' });
    const b = c.tryAcquire({ service: 'gpt', dot: 'dot-a', priority: 'LOW' });
    assert.equal(a.admitted, true); assert.equal(b.admitted, false);
    a.release();
    const events = fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
    const replayed = c.replay(events);
    assert.deepEqual(replayed.decisions.map(x => x.type), ['admitted', 'shed']);
    const restarted = createAdmissionController({ journalPath: file, maxConcurrent: 1, bucketCapacity: 2, refillPerSecond: 1 });
    assert.equal(restarted.snapshot().admitted, 1);
    assert.equal(restarted.snapshot().completed, 1);
    assert.equal(restarted.snapshot().replayHead, replayed.head);
    const lease = restarted.tryAcquire({ service: 'gpt', dot: 'dot-a' });
    assert.equal(lease.admitted, true);
    lease.release();
    const all = fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(restarted.replay(all).events, events.length + 2);
    assert.throws(() => c.replay(events.slice(1)), /admission_wal_chain_invalid/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});


test('service-limited work remains queued until its own semaphore releases', async () => {
  const c = createAdmissionController({ maxConcurrent: 2, serviceLimits: { gpt: 1 }, maxQueue: 8 });
  const first = await c.acquire({ service: 'gpt', dot: 'dot-a' });
  const waiting = c.acquire({ service: 'gpt', dot: 'dot-b', priority: 'HIGH' });
  const otherService = await c.acquire({ service: 'gemini', dot: 'dot-c' });
  otherService.release();
  assert.equal(c.snapshot().queueDepth, 1);
  first.release();
  const granted = await waiting;
  assert.equal(granted.admitted, true);
  granted.release();
  assert.equal(c.snapshot().active, 0);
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
