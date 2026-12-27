'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createJob, transitionJob } = require('../LocalOrchestrator/job-lifecycle.cjs');

const ZERO_HASH = '0'.repeat(64);

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
function digest(value) {
  return crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(canonical(value))).digest('hex');
}

function createHashLedger(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) throw new TypeError('ledger_path_required');
  const target = path.resolve(filePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });

  function read() {
    if (!fs.existsSync(target)) return [];
    const text = fs.readFileSync(target, 'utf8');
    if (text && !text.endsWith('\n')) throw new Error('ledger_truncated_final_record');
    const records = text.split('\n').filter(Boolean).map(line => JSON.parse(line));
    let previousHash = ZERO_HASH;
    records.forEach((record, index) => {
      const { hash, ...unsigned } = record;
      if (record.sequence !== index + 1 || record.previousHash !== previousHash || typeof hash !== 'string' || digest(unsigned) !== hash) {
        throw new Error('ledger_hash_chain_invalid_at_' + (index + 1));
      }
      previousHash = hash;
    });
    return records;
  }

  function append(event) {
    const lockPath = target + '.writer-lock';
    let lockFd;
    try {
      lockFd = fs.openSync(lockPath, 'wx', 0o600);
      fs.writeFileSync(lockFd, JSON.stringify({ pid: process.pid, at: Date.now() }));
      fs.fsyncSync(lockFd);
    } catch (error) {
      if (lockFd !== undefined) { try { fs.closeSync(lockFd); } catch {} }
      if (error && error.code === 'EEXIST') throw new Error('ledger_writer_busy');
      throw error;
    }
    try {
      const records = read();
      const previousHash = records.length ? records[records.length - 1].hash : ZERO_HASH;
      const unsigned = { sequence: records.length + 1, at: new Date().toISOString(), previousHash, ...event };
      const record = { ...unsigned, hash: digest(unsigned) };
      const fd = fs.openSync(target, 'a', 0o600);
      try { fs.writeFileSync(fd, JSON.stringify(record) + '\n'); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      return record;
    } finally {
      try { fs.closeSync(lockFd); } catch {}
      try { fs.unlinkSync(lockPath); } catch {}
    }
  }

  return Object.freeze({ append, read, filePath: target });
}

function evaluateEvidence(task, orchestratorTask, commitEvidence) {
  if (!task || !orchestratorTask || !commitEvidence) return { decision: 0, reason: 'required_evidence_missing' };
  if (task.status !== 'queued' || task.approved !== true) return { decision: 0, reason: 'dots_task_not_owner_approved_and_queued' };
  if (orchestratorTask.state !== 'approved') return { decision: 0, reason: 'independent_orchestrator_approval_missing' };
  const candidate = String(task.input && task.input.candidateCommit || '').toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(candidate)) return { decision: 0, reason: 'candidate_commit_missing' };
  if (String(orchestratorTask.candidateCommit || '').toLowerCase() !== candidate) return { decision: -1, reason: 'candidate_commit_binding_mismatch' };
  if (String(commitEvidence.sha || '').toLowerCase() !== candidate || commitEvidence.exists !== true) return { decision: 0, reason: 'github_commit_evidence_unavailable_or_mismatched' };
  if (commitEvidence.repository !== 'HeavenzFire/HeavenzFire') return { decision: -1, reason: 'github_repository_binding_mismatch' };
  return { decision: 1, reason: 'dots_and_orchestrator_approvals_and_github_commit_bound' };
}

function createUnifiedDispatch({ dots, orchestrator, github, executeLocal, ledger, workerId = 'unified-field-dispatch', now = Date.now, heartbeatIntervalMs = 15000, leaseDurationMs = 60000 }) {
  for (const [name, value] of Object.entries({ dots, orchestrator, github, executeLocal, ledger })) if (!value) throw new TypeError(name + '_adapter_required');
  if (typeof executeLocal !== 'function' || typeof ledger.append !== 'function') throw new TypeError('invalid_execution_or_ledger_adapter');
  if (typeof dots.heartbeatTask !== 'function') throw new TypeError('dots_heartbeat_adapter_required');
  if (!Number.isSafeInteger(heartbeatIntervalMs) || heartbeatIntervalMs < 1 || !Number.isSafeInteger(leaseDurationMs) || leaseDurationMs < 1000 || leaseDurationMs > 300000 || heartbeatIntervalMs >= leaseDurationMs) throw new TypeError('invalid_lease_heartbeat_policy');
  const active = new Set();

  async function dispatchOne() {
    if (active.size) return { state: 'abstained', reason: 'single_slot_busy' };
    const candidates = await dots.listTasks();
    const candidate = candidates.find(task => task.status === 'queued' && task.approved === true);
    if (!candidate) return { state: 'abstained', reason: 'no_owner_approved_dots_task' };

    const orchestratorTaskId = candidate.input && candidate.input.orchestratorTaskId;
    if (typeof orchestratorTaskId !== 'string' || !orchestratorTaskId) {
      const result = { taskId: candidate.id, state: 'abstained', gateDecision: 0, reason: 'orchestrator_task_binding_missing' };
      ledger.append({ taskId: candidate.id, state: result.state, gateDecision: 0, reason: result.reason, atMs: now() });
      return result;
    }
    const orchestratorTask = await orchestrator.getTask(orchestratorTaskId);
    const candidateCommit = String(candidate.input && candidate.input.candidateCommit || '').toLowerCase();
    const commitEvidence = /^[a-f0-9]{40}$/.test(candidateCommit) ? await github.getCommit(candidateCommit) : null;
    const gate = evaluateEvidence(candidate, orchestratorTask, commitEvidence);
    if (gate.decision !== 1) {
      const result = { taskId: candidate.id, state: gate.decision === -1 ? 'failed' : 'abstained', gateDecision: gate.decision, reason: gate.reason };
      ledger.append({ taskId: candidate.id, state: result.state, gateDecision: gate.decision, reason: gate.reason, atMs: now() });
      return result;
    }

    ledger.append({ taskId: candidate.id, state: 'queued', gateDecision: 1, candidateCommit, atMs: now() });
    const leased = await dots.claimNext(workerId, [candidate.type]);
    if (!leased || leased.id !== candidate.id) {
      if (leased) await dots.releaseTask(leased.id, workerId, leased.leaseGeneration, 'candidate_changed_during_dispatch', 1000);
      const result = { taskId: candidate.id, state: 'abstained', gateDecision: 0, reason: 'queue_claim_race' };
      ledger.append({ taskId: candidate.id, state: result.state, gateDecision: 0, reason: result.reason, atMs: now() });
      return result;
    }

    active.add(leased.id);
    let heartbeatCount = 0;
    let heartbeatFailure = null;
    let heartbeatInFlight = Promise.resolve();
    let heartbeatTimer = null;
    const sendHeartbeat = async () => {
      if (heartbeatFailure) return;
      try {
        const renewed = await dots.heartbeatTask(leased.id, workerId, leased.leaseGeneration, leaseDurationMs);
        if (!renewed || renewed.id !== leased.id || renewed.status !== 'leased' ||
            renewed.workerId !== workerId || renewed.leaseGeneration !== leased.leaseGeneration) {
          throw new Error('dots_lease_heartbeat_unverified');
        }
        heartbeatCount += 1;
      } catch (error) {
        heartbeatFailure = new Error('dots_lease_heartbeat_failed:' + String(error && error.message || error).slice(0, 300));
      }
    };
    const stopHeartbeat = async () => {
      if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
      await heartbeatInFlight;
    };
    let job = createJob(leased.id);
    try {
      job = transitionJob(job, 'leased', 1);
      ledger.append({ taskId: leased.id, state: 'leased', gateDecision: 1, candidateCommit, atMs: now() });
      heartbeatTimer = setInterval(() => {
        heartbeatInFlight = heartbeatInFlight.then(sendHeartbeat);
      }, heartbeatIntervalMs);
      if (heartbeatTimer && typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref();
      job = transitionJob(job, 'running', 1);
      ledger.append({ taskId: leased.id, state: 'running', gateDecision: 1, candidateCommit, atMs: now() });
      const execution = await executeLocal({ dotsTask: leased, orchestratorTask, commitEvidence });
      await stopHeartbeat();
      if (heartbeatFailure) throw heartbeatFailure;
      const completedTask = execution && (execution.task || execution);
      if (!completedTask || !['completed', 'verified'].includes(completedTask.state)) {
        throw new Error('orchestrator_execution_not_completed');
      }
      const output = execution && typeof execution === 'object' ? execution : { output: String(execution ?? '') };
      const outputSha256 = digest(output);
      const verified = completedTask.verificationStatus === 'verified' &&
        completedTask.consensus && completedTask.consensus.decision === 1;

      if (!verified) {
        await dots.completeTask(leased.id, workerId, leased.leaseGeneration, {
          state: 'abstained', reason: 'orchestrator_execution_completed_but_independent_UF_TCP_verification_not_ACCEPT',
          outputSha256, candidateCommit, evidence: commitEvidence
        });
        job = transitionJob(job, 'abstained', 0);
        const record = ledger.append({ taskId: leased.id, state: job.state, gateDecision: 0, candidateCommit, outputSha256, leaseHeartbeats: heartbeatCount, reason: 'independent_verification_not_accept', atMs: now() });
        return { taskId: leased.id, state: job.state, gateDecision: 0, outputSha256, ledgerHash: record.hash };
      }

      await dots.completeTask(leased.id, workerId, leased.leaseGeneration, {
        state: 'succeeded', outputSha256, candidateCommit, evidence: commitEvidence
      });
      job = transitionJob(job, 'succeeded', 1);
      const record = ledger.append({ taskId: leased.id, state: job.state, gateDecision: 1, candidateCommit, outputSha256, leaseHeartbeats: heartbeatCount, atMs: now() });
      return { taskId: leased.id, state: job.state, outputSha256, ledgerHash: record.hash };
    } catch (error) {
      await stopHeartbeat();
      const reason = String(error && error.message || error).slice(0, 400);
      try { await dots.failTask(leased.id, workerId, leased.leaseGeneration, reason, { retryable: false }); } catch {}
      job = transitionJob(job, 'failed', 1);
      ledger.append({ taskId: leased.id, state: job.state, gateDecision: 1, candidateCommit, leaseHeartbeats: heartbeatCount, reason, atMs: now() });
      return { taskId: leased.id, state: job.state, reason };
    } finally {
      active.delete(leased.id);
    }
  }

  return Object.freeze({ dispatchOne, activeCount: () => active.size });
}

module.exports = { ZERO_HASH, canonical, digest, createHashLedger, evaluateEvidence, createUnifiedDispatch };
