'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSnapshot, createWalEntry, restoreFromSnapshotAndWal, evaluateBurnIn, runBurnIn, createGoNoGo } = require('../../src/cutover/cold-start-burnin.cjs');

test('snapshot plus WAL restores deterministic state and boot hash', () => {
  const snapshot = createSnapshot({ counter: 2, items: ['a'] }, 4);
  const one = createWalEntry(5, { type: 'increment' }, snapshot.sha256);
  const two = createWalEntry(6, { type: 'append', value: 'b' }, one.sha256);
  const apply = (s, e) => e.type === 'increment' ? { ...s, counter: s.counter + 1 } : { ...s, items: [...s.items, e.value] };
  const a = restoreFromSnapshotAndWal(snapshot, [one, two], apply);
  const b = restoreFromSnapshotAndWal(snapshot, [one, two], apply);
  assert.deepEqual(a, b);
  assert.equal(a.sequence, 6);
  assert.deepEqual(a.state, { counter: 3, items: ['a', 'b'] });
  assert.equal(a.bootHash.length, 64);
});
test('restore rejects snapshot tampering, WAL tampering, and sequence gaps', () => {
  const snapshot = createSnapshot({ n: 1 });
  const entry = createWalEntry(1, { n: 2 }, snapshot.sha256);
  assert.throws(() => restoreFromSnapshotAndWal({ ...snapshot, state: { n: 9 } }, [], x => x), /snapshot_hash_mismatch/);
  assert.throws(() => restoreFromSnapshotAndWal(snapshot, [{ ...entry, event: { n: 3 } }], x => x), /wal_hash_mismatch/);
  assert.throws(() => restoreFromSnapshotAndWal(snapshot, [{ ...entry, sequence: 2 }], x => x), /wal_sequence_mismatch/);
});
test('burn-in error budget is deterministic and enforces minimum samples', () => {
  assert.equal(evaluateBurnIn([{ok:true},{ok:true},{ok:false}], {maxErrorRate:0.34,minSamples:3}).passed, true);
  assert.equal(evaluateBurnIn([{ok:true},{ok:false}], {maxErrorRate:0.1,minSamples:2}).passed, false);
  assert.equal(evaluateBurnIn([], {minSamples:1}).passed, false);
});
test('failed burn-in triggers rollback and produces NO_GO', async () => {
  let clock = 0, calls = 0, rolledBack = false;
  const report = await runBurnIn({ durationMs: 4, now: () => clock, sleep: async ms => { clock += ms; }, intervalMs: 1, operation: async () => { calls++; if (calls === 2) throw Error('synthetic'); }, budget: {maxErrorRate:0,minSamples:2}, rollback: async () => { rolledBack = true; return {performed:true, reason:'burnin_failed'}; } });
  assert.equal(report.decision, 'NO_GO');
  assert.equal(report.rollback.performed, true);
  assert.equal(rolledBack, true);
});
test('go/no-go requires every gate and is stable for identical inputs', () => {
  const input = { coldBoot:{restored:true,bootHash:'a'.repeat(64)}, burnIn:{passed:true,decision:'GO',count:100,errors:0,errorRate:0}, checklist:{snapshotVerified:true,walVerified:true,deterministicHash:true,rollbackReady:true,operatorApproval:true} };
  const a = createGoNoGo(input), b = createGoNoGo(input);
  assert.deepEqual(a, b);
  assert.equal(a.decision, 'GO');
  assert.equal(createGoNoGo({...input, checklist:{...input.checklist, operatorApproval:false}}).decision, 'NO_GO');
});
