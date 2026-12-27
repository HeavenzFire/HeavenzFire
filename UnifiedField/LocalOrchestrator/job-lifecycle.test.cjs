'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { STATES, createJob, evaluateGate, transitionJob } = require('./job-lifecycle.cjs');

test('defines the six H1 lifecycle states', () => {
  assert.deepEqual(STATES, ['queued', 'leased', 'running', 'succeeded', 'failed', 'abstained']);
});

test('creates an immutable queued job without timestamps or telemetry', () => {
  const job = createJob('job-1');
  assert.deepEqual(job, { id: 'job-1', state: 'queued', gateDecision: 1 });
  assert.equal(Object.isFrozen(job), true);
  assert.equal('timestamp' in job, false);
  assert.equal('telemetry' in job, false);
});

test('rejects an empty job identifier', () => {
  assert.throws(() => createJob('  '), /job_id_required/);
});

test('maps ternary gate decisions exactly', () => {
  assert.equal(evaluateGate(1), 'allow');
  assert.equal(evaluateGate(0), 'abstain');
  assert.equal(evaluateGate(-1), 'deny');
  assert.throws(() => evaluateGate(2), /gate_decision_must_be_-1_0_or_1/);
});

test('allows queued to leased to running to succeeded', () => {
  let job = createJob('job-2');
  job = transitionJob(job, 'leased');
  job = transitionJob(job, 'running');
  job = transitionJob(job, 'succeeded');
  assert.equal(job.state, 'succeeded');
});

test('allows a released lease to return to queued', () => {
  const leased = transitionJob(createJob('job-3'), 'leased');
  assert.equal(transitionJob(leased, 'queued').state, 'queued');
});

test('allows an execution failure to enter the failed terminal state', () => {
  const running = transitionJob(transitionJob(createJob('job-fail'), 'leased'), 'running');
  assert.equal(transitionJob(running, 'failed').state, 'failed');
});

test('gate zero abstains without executing the requested transition', () => {
  const result = transitionJob(createJob('job-4'), 'leased', 0);
  assert.equal(result.state, 'abstained');
  assert.equal(result.gateDecision, 0);
});

test('gate minus one denies by failing closed', () => {
  const result = transitionJob(createJob('job-5'), 'leased', -1);
  assert.equal(result.state, 'failed');
  assert.equal(result.gateDecision, -1);
});

test('rejects invalid and skipped transitions', () => {
  assert.throws(() => transitionJob(createJob('job-6'), 'running'), /invalid_job_transition/);
  assert.throws(() => transitionJob(createJob('job-6'), 'unknown'), /invalid_job_transition/);
});

test('terminal states cannot transition again', () => {
  const succeeded = transitionJob(transitionJob(transitionJob(createJob('job-7'), 'leased'), 'running'), 'succeeded');
  assert.throws(() => transitionJob(succeeded, 'queued'), /terminal_job_state_is_immutable/);
  const abstained = transitionJob(createJob('job-8'), 'leased', 0);
  assert.throws(() => transitionJob(abstained, 'leased'), /terminal_job_state_is_immutable/);
});

test('does not mutate prior job snapshots', () => {
  const queued = createJob('job-9');
  const leased = transitionJob(queued, 'leased');
  assert.equal(queued.state, 'queued');
  assert.equal(leased.state, 'leased');
});
