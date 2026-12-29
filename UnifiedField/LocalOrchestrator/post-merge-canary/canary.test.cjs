'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runPostMergeCanary, stateHash, decisionFor } = require('./canary.cjs');

function fixture({ smoke = true, health = true, budget = 0.95 } = {}) {
  const state = { revision: 7, records: ['a', 'b'], config: { mode: 'stable' } };
  const original = structuredClone(state);
  const calls = [];
  const adapter = {
    async captureSnapshot() { return structuredClone(state); },
    async restoreSnapshot(snapshot) { Object.keys(state).forEach((key) => delete state[key]); Object.assign(state, structuredClone(snapshot)); },
    async getState() { return structuredClone(state); },
    async runSmokeTests() { state.revision += 1; return smoke; },
    async getHealth() { return health; },
    async getErrorBudget() { return budget; },
    async promote(commit) { calls.push(['promote', commit]); },
    async rollbackCommit(commit) { calls.push(['rollback', commit]); },
    async audit(event) { calls.push(['audit', event.type]); }
  };
  return { state, original, calls, adapter };
}

const options = { previousKnownGoodCommit: 'good-commit', candidateCommit: 'candidate-commit', minimumErrorBudgetRemaining: 0.2 };

test('injected smoke failure restores exact state hash and rolls commit back', async () => {
  const f = fixture({ smoke: false });
  const result = await runPostMergeCanary(f.adapter, options);
  assert.equal(result.decision, 'ROLLBACK');
  assert.equal(result.failureReason, 'smoke_tests_failed');
  assert.equal(result.rollbackStateRestored, true);
  assert.equal(result.baselineStateHash, stateHash(f.original));
  assert.equal(result.finalStateHash, stateHash(f.original));
  assert.deepEqual(f.calls.filter((x) => x[0] === 'rollback'), [['rollback', 'good-commit']]);
  assert.equal(f.calls.some((x) => x[0] === 'promote'), false);
  assert.deepEqual(result.events.map((x) => x.type), [
    'canary_started', 'canary_rollback_triggered', 'canary_rolled_back'
  ]);
});

test('healthy canary promotes candidate and emits deterministic audit sequence', async () => {
  const first = fixture();
  const second = fixture();
  const a = await runPostMergeCanary(first.adapter, options);
  const b = await runPostMergeCanary(second.adapter, options);
  assert.equal(a.decision, 'PROMOTE');
  assert.equal(a.failureReason, null);
  assert.deepEqual(first.calls.filter((x) => x[0] === 'promote'), [['promote', 'candidate-commit']]);
  assert.equal(first.calls.some((x) => x[0] === 'rollback'), false);
  assert.deepEqual(a.events, b.events);
});

test('health and error-budget gates independently prevent promotion', async () => {
  assert.equal(decisionFor({ smokePassed: true, healthPassed: false, errorBudgetRemaining: 1, minimumErrorBudgetRemaining: 0.2 }), 'ROLLBACK');
  assert.equal(decisionFor({ smokePassed: true, healthPassed: true, errorBudgetRemaining: 0.1, minimumErrorBudgetRemaining: 0.2 }), 'ROLLBACK');
});

test('rollback mismatch fails closed and never invokes commit rollback as if restored', async () => {
  const f = fixture({ smoke: false });
  f.adapter.restoreSnapshot = async () => { f.state.revision = 999; };
  await assert.rejects(runPostMergeCanary(f.adapter, options), /rollback state hash mismatch/);
  assert.equal(f.calls.some((x) => x[0] === 'promote'), false);
  assert.equal(f.calls.some((x) => x[0] === 'rollback'), false);
});
