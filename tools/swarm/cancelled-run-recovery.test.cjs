'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRecoveryPlan, classifyP0, EXIT } = require('./cancelled-run-recovery.cjs');

test('classifies only P0 cancelled, queued, and failed runs', () => {
  assert.equal(classifyP0({ priority: 'P0', status: 'cancelled' }), 'cancelled');
  assert.equal(classifyP0({ priority: 'P0', status: 'queued' }), 'queued');
  assert.equal(classifyP0({ priority: 'P0', status: 'failed' }), 'failed');
  assert.equal(classifyP0({ priority: 'P1', status: 'failed' }), null);
  assert.equal(classifyP0({ priority: 'P0', status: 'completed' }), null);
});

test('actions are deterministic and ordered cancelled, failed, queued then run id', () => {
  const plan = createRecoveryPlan({ runs: [
    { id: 8, priority: 'P0', status: 'queued' },
    { id: 9, priority: 'P0', status: 'failed' },
    { id: 4, priority: 'P0', status: 'cancelled' },
    { id: 2, priority: 'P0', status: 'cancelled' }
  ] });
  assert.deepEqual(plan.actions.map(x => x.runId), [2, 4, 9, 8]);
  assert.deepEqual(plan.counts, { cancelled: 2, queued: 1, failed: 1 });
  assert.equal(plan.verdict, 'HOLD');
  assert.equal(plan.exitCode, EXIT.HOLD);
  assert.equal(plan.dispatch, false);
});

test('non-P0 records do not create recovery actions', () => {
  const plan = createRecoveryPlan({ runs: [{ id: 1, priority: 'P1', status: 'failed' }] });
  assert.equal(plan.verdict, 'CLEAR');
  assert.equal(plan.exitCode, EXIT.PLAN);
  assert.equal(plan.actions.length, 0);
});

test('duplicate IDs fail closed', () => {
  const plan = createRecoveryPlan({ runs: [
    { id: 7, priority: 'P0', status: 'cancelled' },
    { id: 7, priority: 'P0', status: 'failed' }
  ] });
  assert.equal(plan.verdict, 'FAIL');
  assert.equal(plan.exitCode, EXIT.FAIL);
  assert.equal(plan.dispatch, false);
});

test('malformed input fails closed', () => {
  assert.equal(createRecoveryPlan({}).exitCode, EXIT.FAIL);
  assert.equal(createRecoveryPlan({ runs: [{ id: 'bad', priority: 'P0', status: 'queued' }] }).exitCode, EXIT.FAIL);
});

for (const mode of ['no-inference', 'observed-inference']) {
  test('10k-run sandbox ' + mode + ' path is deterministic and plan-only', () => {
    const runs = Array.from({ length: 10000 }, (_, i) => ({
      id: i + 1,
      priority: i % 4 === 0 ? 'P1' : 'P0',
      status: ['cancelled', 'failed', 'queued', 'completed'][i % 4],
      inferenceMode: mode
    }));
    const first = createRecoveryPlan({ runs });
    const second = createRecoveryPlan({ runs });
    assert.deepEqual(first, second);
    assert.equal(first.counts.cancelled + first.counts.failed + first.counts.queued, 7500);
    assert.equal(first.actions.length, 7500);
    assert.equal(first.dispatch, false);
    assert.equal(first.exitCode, EXIT.HOLD);
  });
}
