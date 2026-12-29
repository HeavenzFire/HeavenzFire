'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { replay, createReplayQuarantine, replayFromDurableState, seededRandom, orderedEvents } = require('./replay-quarantine.cjs');
const makeQuarantine = () => createReplayQuarantine({ filePath: path.join(os.tmpdir(), 'hf-replay-quarantine-' + require('node:crypto').randomUUID() + '.jsonl') });
const reducer = (state, event, ctx) => ({ total: (state.total || 0) + event.value, draws: [...(state.draws || []), ctx.random()], times: [...(state.times || []), ctx.now()] });
const events = Array.from({ length: 25 }, (_, i) => ({ sequence: i + 1, type: 'increment', value: i + 1 }));
test('100 clean replays produce the identical canonical state hash', () => {
  const hashes = Array.from({ length: 100 }, () => replay({ events, reducer, seed: 481, epochMs: 1700000000000 }).stateHash);
  assert.equal(new Set(hashes).size, 1);
});
test('seeded RNG and clock are repeatable', () => {
  const a = seededRandom(9), b = seededRandom(9);
  assert.deepEqual(Array.from({ length: 20 }, a), Array.from({ length: 20 }, b));
  assert.equal(replay({ events, reducer, seed: 9, epochMs: 1000 }).stateHash, replay({ events, reducer, seed: 9, epochMs: 1000 }).stateHash);
});
test('canonical event ordering is independent of input order', () => {
  assert.equal(replay({ events, reducer, seed: 3 }).stateHash, replay({ events: events.slice().reverse(), reducer, seed: 3 }).stateHash);
});
test('sequence gaps and duplicates fail closed', () => {
  assert.throws(() => orderedEvents([{ sequence: 1, type: 'x' }, { sequence: 3, type: 'x' }]), /replay_sequence_invalid/);
  assert.throws(() => orderedEvents([{ sequence: 1, type: 'x' }, { sequence: 1, type: 'x' }]), /replay_sequence_invalid/);
});
test('100 injected divergences are quarantined with explicit reasons', () => {
  const q = makeQuarantine();
  for (let i = 0; i < 100; i++) {
    const r = q.verifyAndQuarantine({ id: 'dot-' + i, expectedHash: 'a'.repeat(64), actualHash: 'b'.repeat(64), reason: 'injected_divergence' });
    assert.equal(r.quarantined, true); assert.equal(q.isQuarantined('dot-' + i), true); assert.equal(q.get('dot-' + i).reason, 'injected_divergence');
  }
  assert.equal(q.size(), 100);
});
test('clean replay is never quarantined', () => {
  const q = makeQuarantine(), hash = replay({ events, reducer, seed: 8 }).stateHash;
  const verdict = q.verifyAndQuarantine({ id: 'clean-dot', expectedHash: hash, actualHash: hash });
  assert.equal(verdict.matched, true); assert.equal(verdict.quarantined, false); assert.equal(q.size(), 0);
});
test('duplicate quarantine requests do not duplicate records', () => {
  const q = makeQuarantine(); q.quarantine({ id: 'job-1', reason: 'divergence' });
  assert.equal(q.quarantine({ id: 'job-1', reason: 'different' }).duplicate, true); assert.equal(q.size(), 1);
});
test('replay resumes from snapshot and WAL and checks the final state hash', () => {
  const prefix = replay({ events: events.slice(0, 10), reducer, seed: 17 }), snapshot = { sequence: 10, state: prefix.state };
  const expected = replay({ snapshot, events: events.slice(10), reducer, seed: 17 }).stateHash, q = makeQuarantine();
  const restored = replayFromDurableState({ snapshot, walEvents: events, reducer, expectedHash: expected, id: 'restore-1', quarantine: q, seed: 17 });
  assert.equal(restored.verdict.matched, true); assert.equal(q.size(), 0);
});
test('replay detects state divergence and quarantines the affected job', () => {
  const prefix = replay({ events: events.slice(0, 10), reducer, seed: 17 }), snapshot = { sequence: 10, state: prefix.state }, q = makeQuarantine();
  const restored = replayFromDurableState({ snapshot, walEvents: events, reducer, expectedHash: 'f'.repeat(64), id: 'restore-bad', quarantine: q, seed: 17 });
  assert.equal(restored.verdict.quarantined, true); assert.equal(q.get('restore-bad').reason, 'state_hash_divergence');
});
test('10k-event replay reports throughput and P95', () => {
  const rows = Array.from({ length: 10000 }, (_, i) => ({ sequence: i + 1, type: 'increment', value: 1 })), samples = [];
  for (let i = 0; i < 5; i++) {
    const start = process.hrtime.bigint(), result = replay({ events: rows, reducer: (s, e) => ({ total: (s.total || 0) + e.value }) });
    samples.push(Number(process.hrtime.bigint() - start) / 1e6); assert.equal(result.state.total, 10000);
  }
  samples.sort((a, b) => a - b);
  const p95 = samples[Math.ceil(samples.length * .95) - 1], totalMs = samples.reduce((sum, x) => sum + x, 0);
  const throughputPerSecond = samples.length * 10000 / (totalMs / 1000);
  process.stdout.write(JSON.stringify({ gate: 'replay_10k_perf', runs: samples.length, throughputEventsPerSecond: Number(throughputPerSecond.toFixed(2)), p95Ms: Number(p95.toFixed(3)) }) + '\n');
  assert.ok(Number.isFinite(p95) && p95 >= 0); assert.ok(Number.isFinite(throughputPerSecond) && throughputPerSecond > 0);
});

test('quarantine WAL survives restart and deduplicates persisted records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-quarantine-wal-'));
  const filePath = path.join(dir, 'quarantine.jsonl');
  try {
    const first = createReplayQuarantine({ filePath });
    const created = first.quarantine({ id: 'persisted-job', reason: 'state_hash_divergence', expectedHash: 'a', actualHash: 'b' });
    assert.equal(created.state, 'quarantined');
    const reopened = createReplayQuarantine({ filePath });
    assert.equal(reopened.isQuarantined('persisted-job'), true);
    assert.equal(reopened.size(), 1);
    assert.equal(reopened.quarantine({ id: 'persisted-job', reason: 'other' }).duplicate, true);
    assert.equal(fs.readFileSync(filePath, 'utf8').trim().split('\n').length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
