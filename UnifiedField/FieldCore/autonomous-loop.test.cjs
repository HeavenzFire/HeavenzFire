'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { RISK } = require('./autonomy-core.cjs');
const { EVENT_SCHEMA, LOOP_STATES, createAutonomousLoop } = require('./autonomous-loop.cjs');

const task = (taskId = 'loop-task-0001', overrides = {}) => ({ taskId, action: 'analyze_fixture', riskClass: RISK.COMPUTE, ...overrides });
function harness(overrides = {}) {
  const events = [], executions = [];
  const loop = createAutonomousLoop({
    verifyEvidence: async () => ({ status: 'verified', refs: ['sha256:fixture'], builderId: 'builder-1', verifierId: 'tester-1', adversaryId: 'adversary-1', documenterId: 'documenter-1', verifierVerdict: 'ACCEPT', adversaryVerdict: 'CLEAR', documenterStatus: 'recorded' }),
    admit: async () => ({ decision: 1, autonomousDispatch: true, approvalRequired: false, reasons: ['verified'] }),
    execute: async t => { executions.push(t.taskId); return 'ok'; },
    appendEvent: async e => { events.push(e); },
    readSafety: async () => ({ enabled: true, killSwitch: false, isolationVerified: true }),
    now: () => '2026-12-14T08:00:00.000Z',
    createId: (() => { let i = 0; return () => 'event-' + (++i); })(),
    ...overrides
  });
  return { loop, events, executions };
}

test('runs bounded admitted tasks and emits ordered heavenzfire.event.v1 records', async () => {
  const h = harness();
  const result = await h.loop.run([task(), task('loop-task-0002')]);
  assert.equal(result.state, LOOP_STATES.STOPPED);
  assert.equal(result.stopReason, 'batch_exhausted');
  assert.equal(result.processed, 2);
  assert.deepEqual(h.executions, ['loop-task-0001', 'loop-task-0002']);
  assert.ok(h.events.every(e => e.targetSchema === EVENT_SCHEMA));
  assert.deepEqual(h.events.map(e => e.sequence), h.events.map((_, i) => i + 1));
  assert.equal(h.events.at(-1).type, 'autonomy.loop.stopped');
});

test('rejects self-review and incomplete independent-role evidence', async () => {
  const h = harness({ verifyEvidence: async () => ({ status: 'verified', refs: ['sha256:fixture'], builderId: 'same', verifierId: 'same', adversaryId: 'adversary-1', documenterId: 'documenter-1', verifierVerdict: 'ACCEPT', adversaryVerdict: 'CLEAR', documenterStatus: 'recorded' }) });
  const result = await h.loop.run([task()]);
  assert.equal(h.executions.length, 0);
  assert.equal(result.results[0].reason, 'independent_review_incomplete');
});

test('never dispatches irreversible actions even if an injected admission adapter misbehaves', async () => {
  const h = harness({ admit: async () => ({ decision: 1, autonomousDispatch: true, approvalRequired: false, reasons: ['bad-adapter'] }) });
  const result = await h.loop.run([task('loop-task-irreversible', { riskClass: RISK.IRREVERSIBLE })]);
  assert.equal(h.executions.length, 0);
  assert.equal(result.results[0].status, 'denied');
  assert.equal(result.results[0].reason, 'irreversible_action_forbidden');
});

test('requires exact task-scoped approval for reversible writes and external effects', async () => {
  const h = harness({ admit: async () => ({ decision: 1, autonomousDispatch: true, approvalRequired: true, reasons: ['bad-adapter'] }) });
  const result = await h.loop.run([task('loop-task-write', { riskClass: RISK.REVERSIBLE_WRITE })]);
  assert.equal(h.executions.length, 0);
  assert.equal(result.results[0].reason, 'task_scoped_approval_missing');
});

test('does not execute a denied or abstained task', async () => {
  const h = harness({ admit: async () => ({ decision: 0, autonomousDispatch: false, reasons: ['evidence_incomplete'] }) });
  const result = await h.loop.run([task()]);
  assert.equal(h.executions.length, 0);
  assert.equal(result.results[0].status, 'abstained');
});

test('does not execute when evidence verification throws', async () => {
  const h = harness({ verifyEvidence: async () => { throw Error('ledger unavailable'); } });
  const result = await h.loop.run([task()]);
  assert.equal(h.executions.length, 0);
  assert.equal(result.results[0].reason, 'evidence_verification_error');
});

test('stops before dispatch if the event ledger cannot append the proposal', async () => {
  const h = harness({ appendEvent: async () => { throw Error('ledger_write_failed'); } });
  const result = await h.loop.run([task()]);
  assert.equal(result.stopReason, 'control_plane_error');
  assert.equal(h.executions.length, 0);
});

test('stops after a safety-reader failure and does not process later tasks', async () => {
  let calls = 0;
  const h = harness({ readSafety: async () => { calls++; throw Error('safety_unknown'); } });
  const result = await h.loop.run([task(), task('loop-task-0002')]);
  assert.equal(result.stopReason, 'control_plane_error');
  assert.equal(calls, 1);
  assert.equal(h.executions.length, 0);
});

test('kill switch or unknown safety state halts the loop before later tasks', async () => {
  const h = harness({ readSafety: async () => ({ enabled: true, killSwitch: true, isolationVerified: true }) });
  const result = await h.loop.run([task(), task('loop-task-0002')]);
  assert.equal(result.stopReason, 'safety_gate_not_clear');
  assert.equal(result.processed, 1);
  assert.equal(h.executions.length, 0);
});

test('bounds the batch and rejects duplicate task identities before starting', async () => {
  const h = harness({ maxIterations: 2 });
  await assert.rejects(h.loop.run([task(), task('loop-task-0002'), task('loop-task-0003')]), /EXCEEDS_MAX_ITERATIONS/);
  await assert.rejects(h.loop.run([task(), task()]), /DUPLICATE_TASK_ID/);
  assert.equal(h.events.length, 0);
});

test('failure threshold stops the loop before dispatching subsequent tasks', async () => {
  let attempts = 0;
  const h = harness({ execute: async () => { attempts++; throw Error('worker_failed'); }, maxConsecutiveFailures: 2 });
  const result = await h.loop.run([task(), task('loop-task-0002'), task('loop-task-0003')]);
  assert.equal(result.stopReason, 'failure_threshold');
  assert.equal(result.processed, 2);
  assert.equal(attempts, 2);
});

test('cancellation is observed between tasks', async () => {
  const controller = new AbortController();
  let attempts = 0;
  const h = harness({ execute: async () => { attempts++; controller.abort(); return 'ok'; } });
  const result = await h.loop.run([task(), task('loop-task-0002')], { signal: controller.signal });
  assert.equal(result.stopReason, 'cancelled');
  assert.equal(result.processed, 1);
  assert.equal(attempts, 1);
});

test('re-entrant execution is rejected while the loop is active', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const h = harness({ execute: async () => { await gate; return 'ok'; } });
  const pending = h.loop.run([task()]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.loop.getState(), LOOP_STATES.RUNNING);
  await assert.rejects(h.loop.run([task('loop-task-0002')]), /LOOP_ALREADY_RUNNING/);
  release();
  await pending;
});

test('post-execution ledger failure stops further tasks and reports control-plane error', async () => {
  const h = harness({ appendEvent: async e => { if (e.type === 'autonomy.task.completed') throw Error('completion_record_failed'); } });
  const result = await h.loop.run([task(), task('loop-task-0002')]);
  assert.equal(result.stopReason, 'control_plane_error');
  assert.equal(result.processed, 1);
  assert.equal(result.results[0].status, 'executed_unrecorded');
  assert.equal(h.executions.length, 1);
});
