'use strict';

const STATES = Object.freeze(['queued', 'leased', 'running', 'succeeded', 'failed', 'abstained']);
const TERMINAL = new Set(['succeeded', 'failed', 'abstained']);
const TRANSITIONS = Object.freeze({
  queued: new Set(['leased', 'failed']),
  leased: new Set(['queued', 'running', 'failed']),
  running: new Set(['succeeded', 'failed'])
});

function evaluateGate(decision) {
  if (decision !== 1 && decision !== 0 && decision !== -1) {
    throw new TypeError('gate_decision_must_be_-1_0_or_1');
  }
  return decision === 1 ? 'allow' : decision === 0 ? 'abstain' : 'deny';
}

function createJob(id) {
  if (typeof id !== 'string' || !id.trim()) throw new TypeError('job_id_required');
  return Object.freeze({ id, state: 'queued', gateDecision: 1 });
}

function transitionJob(job, nextState, decision = 1) {
  if (!job || typeof job.id !== 'string' || !STATES.includes(job.state)) {
    throw new TypeError('valid_job_required');
  }
  const gate = evaluateGate(decision);
  if (TERMINAL.has(job.state)) throw new Error('terminal_job_state_is_immutable');
  if (gate === 'abstain') {
    return Object.freeze({ id: job.id, state: 'abstained', gateDecision: 0 });
  }
  if (gate === 'deny') {
    return Object.freeze({ id: job.id, state: 'failed', gateDecision: -1 });
  }
  if (!STATES.includes(nextState) || !TRANSITIONS[job.state]?.has(nextState)) {
    throw new Error('invalid_job_transition:' + job.state + '->' + String(nextState));
  }
  return Object.freeze({ id: job.id, state: nextState, gateDecision: 1 });
}

module.exports = { STATES, createJob, evaluateGate, transitionJob };
