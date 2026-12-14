'use strict';

const { randomUUID } = require('node:crypto');
const { RISK } = require('./autonomy-core.cjs');

const EVENT_SCHEMA = 'heavenzfire.event.v1';
const LOOP_STATES = Object.freeze({ IDLE: 'idle', RUNNING: 'running', STOPPED: 'stopped' });
const TERMINAL_DECISIONS = new Set([-1, 0, 1]);

function boundedInteger(value, fallback, min, max, name) {
  const n = value === undefined ? fallback : value;
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw new RangeError(name + ' must be an integer from ' + min + ' to ' + max);
  }
  return n;
}

function hasIndependentVerdicts(evidence) {
  if (!evidence || evidence.status !== 'verified' || !Array.isArray(evidence.refs) || evidence.refs.length === 0) return false;
  const actors = [evidence.builderId, evidence.verifierId, evidence.adversaryId, evidence.documenterId];
  if (actors.some(actor => typeof actor !== 'string' || !actor.trim())) return false;
  if (new Set(actors).size !== actors.length) return false;
  return evidence.verifierVerdict === 'ACCEPT' && evidence.adversaryVerdict === 'CLEAR' && evidence.documenterStatus === 'recorded';
}

function validateTask(task) {
  if (!task || typeof task !== 'object' || Array.isArray(task)) throw new TypeError('TASK_INVALID');
  if (typeof task.taskId !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(task.taskId)) throw new TypeError('TASK_ID_INVALID');
  if (typeof task.action !== 'string' || !task.action.trim()) throw new TypeError('TASK_ACTION_INVALID');
  if (![RISK.READ_ONLY, RISK.COMPUTE, RISK.REVERSIBLE_WRITE, RISK.EXTERNAL_EFFECT, RISK.IRREVERSIBLE].includes(task.riskClass)) throw new TypeError('TASK_RISK_INVALID');
  return task;
}

function createAutonomousLoop({
  verifyEvidence,
  admit,
  execute,
  appendEvent,
  readSafety,
  now = () => new Date().toISOString(),
  createId = randomUUID,
  maxIterations = 8,
  maxConsecutiveFailures = 2
} = {}) {
  if (typeof verifyEvidence !== 'function' || typeof admit !== 'function' ||
      typeof execute !== 'function' || typeof appendEvent !== 'function' ||
      typeof readSafety !== 'function') {
    throw new TypeError('LOOP_DEPENDENCIES_REQUIRED');
  }
  maxIterations = boundedInteger(maxIterations, 8, 1, 100, 'maxIterations');
  maxConsecutiveFailures = boundedInteger(maxConsecutiveFailures, 2, 1, 10, 'maxConsecutiveFailures');

  let state = LOOP_STATES.IDLE;
  let sequence = 0;

  async function emit(type, taskId, payload = {}, evidenceRefs = []) {
    const event = Object.freeze({
      targetSchema: EVENT_SCHEMA,
      eventId: createId(),
      sequence: ++sequence,
      occurredAt: now(),
      producer: 'autonomous-loop',
      type,
      taskId: taskId || null,
      payload,
      evidenceRefs: [...evidenceRefs]
    });
    // A failed append is fatal: never dispatch work without its preceding record.
    await appendEvent(event);
    return event;
  }

  async function run(tasks, { signal } = {}) {
    if (state === LOOP_STATES.RUNNING) throw new Error('LOOP_ALREADY_RUNNING');
    if (!Array.isArray(tasks)) throw new TypeError('TASK_LIST_REQUIRED');
    if (tasks.length > maxIterations) throw new RangeError('TASK_BATCH_EXCEEDS_MAX_ITERATIONS');
    const seen = new Set();
    for (const task of tasks) {
      validateTask(task);
      if (seen.has(task.taskId)) throw new Error('DUPLICATE_TASK_ID');
      seen.add(task.taskId);
    }

    state = LOOP_STATES.RUNNING;
    const results = [];
    let consecutiveFailures = 0;
    let stopReason = 'batch_exhausted';
    try {
      await emit('autonomy.loop.started', null, { taskCount: tasks.length, maxIterations });
      for (const task of tasks) {
        if (signal?.aborted) { stopReason = 'cancelled'; break; }
        const taskId = task.taskId;
        await emit('autonomy.task.proposed', taskId, { action: task.action, riskClass: task.riskClass });

        let evidence;
        try {
          evidence = await verifyEvidence(task);
        } catch (error) {
          const reason = 'evidence_verification_error';
          await emit('autonomy.task.abstained', taskId, { reason, error: String(error?.message || error) });
          results.push({ taskId, status: 'abstained', reason });
          continue;
        }
        const refs = Array.isArray(evidence?.refs) ? evidence.refs : [];
        await emit('autonomy.task.evidence_checked', taskId, { status: evidence?.status || 'missing' }, refs);
        if (!hasIndependentVerdicts(evidence) || refs.some(ref => typeof ref !== 'string' || !ref.trim())) {
          await emit('autonomy.task.abstained', taskId, { reason: 'independent_review_incomplete' }, refs);
          results.push({ taskId, status: 'abstained', reason: 'independent_review_incomplete' });
          continue;
        }

        const safety = await readSafety(task);
        if (!safety || safety.enabled !== true || safety.killSwitch !== false || safety.isolationVerified !== true) {
          stopReason = 'safety_gate_not_clear';
          await emit('autonomy.task.abstained', taskId, { reason: stopReason }, refs);
          results.push({ taskId, status: 'abstained', reason: stopReason });
          break;
        }
        if (task.riskClass === RISK.IRREVERSIBLE) {
          await emit('autonomy.task.denied', taskId, { reason: 'irreversible_action_forbidden' }, refs);
          results.push({ taskId, status: 'denied', reason: 'irreversible_action_forbidden', decision: -1 });
          continue;
        }
        const admission = await admit({ ...task, evidence, safety });
        const approvalRequired = task.riskClass === RISK.REVERSIBLE_WRITE || task.riskClass === RISK.EXTERNAL_EFFECT;
        const approval = task.approval;
        const approvalMatches = approval && approval.status === 'approved' && approval.action === task.action && approval.taskId === task.taskId;
        if (approvalRequired && (!approvalMatches || admission?.approvalRequired !== true)) {
          await emit('autonomy.task.abstained', taskId, { reason: 'task_scoped_approval_missing' }, refs);
          results.push({ taskId, status: 'abstained', reason: 'task_scoped_approval_missing' });
          continue;
        }
        if (!admission || !TERMINAL_DECISIONS.has(admission.decision) || admission.autonomousDispatch !== true || admission.decision !== 1) {
          const decision = admission?.decision === -1 ? 'denied' : 'abstained';
          const reason = Array.isArray(admission?.reasons) ? admission.reasons.join(',') : 'admission_not_allow';
          await emit('autonomy.task.' + decision, taskId, { decision: admission?.decision ?? null, reason }, refs);
          results.push({ taskId, status: decision, reason, decision: admission?.decision ?? null });
          continue;
        }

        // The loop itself never widens authority: only the admission policy may permit dispatch.
        await emit('autonomy.task.admitted', taskId, { riskClass: task.riskClass, approvalRequired: admission.approvalRequired === true }, refs);
        try {
          const output = await execute(task, { admission, evidence, safety, signal });
          try {
            await emit('autonomy.task.completed', taskId, { outcome: 'completed' }, refs);
            results.push({ taskId, status: 'completed', output });
            consecutiveFailures = 0;
          } catch (error) {
            results.push({ taskId, status: 'executed_unrecorded', reason: 'completion_event_append_failed' });
            const wrapped = new Error('completion_event_append_failed');
            wrapped.code = 'CONTROL_PLANE_APPEND_FAILED';
            throw wrapped;
          }
        } catch (error) {
          if (error?.code === 'CONTROL_PLANE_APPEND_FAILED') throw error;
          consecutiveFailures += 1;
          const reason = String(error?.message || error).slice(0, 512);
          await emit('autonomy.task.failed', taskId, { reason, consecutiveFailures }, refs);
          results.push({ taskId, status: 'failed', reason });
          if (consecutiveFailures >= maxConsecutiveFailures) { stopReason = 'failure_threshold'; break; }
        }
      }
      await emit('autonomy.loop.stopped', null, { stopReason, processed: results.length });
      return Object.freeze({ state: LOOP_STATES.STOPPED, stopReason, processed: results.length, results: Object.freeze(results) });
    } catch (error) {
      // Ledger failure or safety-reader failure halts the loop. Do not continue to later tasks.
      state = LOOP_STATES.STOPPED;
      return Object.freeze({ state, stopReason: 'control_plane_error', error: String(error?.message || error).slice(0, 512), processed: results.length, results: Object.freeze(results) });
    } finally {
      state = LOOP_STATES.STOPPED;
    }
  }

  return Object.freeze({ run, getState: () => state, getSequence: () => sequence, maxIterations, maxConsecutiveFailures });
}

module.exports = { EVENT_SCHEMA, LOOP_STATES, createAutonomousLoop, hasIndependentVerdicts };
