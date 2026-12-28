'use strict';

const crypto = require('node:crypto');
const { appendEvidence } = require('../FieldCore/evidence-ledger.cjs');
const { DECISIONS, evaluatePolicy } = require('../FieldCore/ternary-policy-engine.cjs');
const { WorkerFleet, ROLE_IDS } = require('./fleet.cjs');

const ALLOWED_ACTIONS = Object.freeze([
  'defensive.analysis',
  'deescalation.support',
  'child.protection.review',
  'evidence.validation',
  'test.validation'
]);
const DENIED_ACTIONS = Object.freeze([
  'credential.extraction',
  'captcha.bypass',
  'paywall.bypass',
  'external.contact',
  'targeting',
  'harassment'
]);
const REVIEW_ROLES = Object.freeze([
  'test-engineer',
  'security-reviewer',
  'adversarial-verifier',
  'evidence-auditor'
]);
const HASH_RE = /^[a-f0-9]{64}$/;

function boundedText(value, field, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new TypeError(field + ' must be non-empty text up to ' + max + ' characters');
  }
  return value.trim();
}

function hashText(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

class SwarmCoordinator {
  constructor({ fleet = new WorkerFleet(), evidencePath, clock = () => Date.now(), maxTaskRecords = 10000 } = {}) {
    this.fleet = fleet;
    this.evidencePath = evidencePath;
    this.clock = clock;
    this.maxTaskRecords = maxTaskRecords;
    this.tasks = new Map();
  }

  record(taskId, kind, summary, actor, artifactSha256 = null) {
    if (typeof this.evidencePath !== 'string' || !this.evidencePath.trim()) {
      const error = new Error('HF_ONLINE_FLEET_EVIDENCE_PATH must name an append-only evidence ledger.');
      error.code = 'EVIDENCE_STORE_UNCONFIGURED';
      throw error;
    }
    return appendEvidence(this.evidencePath, {
      taskId,
      kind,
      summary,
      actor,
      observedAt: new Date(this.clock()).toISOString(),
      artifactSha256
    });
  }

  submitWork(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, code: 'INVALID_TASK' };
    let id, payload, action;
    try {
      id = boundedText(input.id, 'id', 128);
      payload = boundedText(input.payload, 'payload', 4000);
      action = boundedText(input.action, 'action', 80);
    } catch (error) {
      return { ok: false, code: 'INVALID_TASK', message: error.message };
    }
    const existing = this.tasks.get(id);
    const payloadHash = crypto.createHash('sha256').update(payload).digest('hex');
    const requestHash = crypto.createHash('sha256')
      .update(JSON.stringify({ action, evidence: input.evidence || null, payload }))
      .digest('hex');
    if (existing) {
      return existing.requestHash === requestHash
        ? { ok: true, duplicate: true, taskId: id, gate: existing.gate }
        : { ok: false, code: 'TASK_ID_CONFLICT' };
    }
    if (this.tasks.size >= this.maxTaskRecords) {
      this.fleet.counts.rejectedByBackpressure++;
      return { ok: false, code: 'ONLINE_TASK_HISTORY_FULL', cap: this.maxTaskRecords };
    }
    const queuedRoles = [...this.tasks.values()]
      .reduce((count, task) => count + task.roles.filter(role => role.state === 'pending').length, 0);
    if (queuedRoles + ROLE_IDS.length > this.fleet.queueCap) {
      this.fleet.counts.rejectedByBackpressure++;
      return { ok: false, code: 'ONLINE_BACKPRESSURE_FULL', cap: this.fleet.queueCap };
    }
    const gate = evaluatePolicy({
      action,
      taskId: id,
      policy: { allowActions: ALLOWED_ACTIONS, denyActions: DENIED_ACTIONS, requireApproval: false },
      evidence: input.evidence,
      approval: { status: 'not_required' }
    });
    try {
      this.record(id, 'task_gate', 'Task admission gate: ' + gate.label, 'coordinator', payloadHash);
    } catch (error) {
      return { ok: false, code: error.code || 'EVIDENCE_WRITE_FAILED', message: error.message };
    }
    const task = {
      id,
      action,
      payload,
      payloadHash,
      requestHash,
      gate,
      createdAt: this.clock(),
      roles: ROLE_IDS.map(roleId => ({ roleId, state: gate.decision === DECISIONS.ALLOW ? 'pending' : 'not_run', workerId: null, artifactHash: null })),
      reviews: []
    };
    this.tasks.set(id, task);
    return { ok: true, taskId: id, gate, roleCount: ROLE_IDS.length, accepted: gate.decision === DECISIONS.ALLOW };
  }

  claim(workerId) {
    const worker = this.fleet.online.get(workerId);
    const now = this.clock();
    if (!worker) return { ok: false, code: 'UNKNOWN_WORKER' };
    if (worker.leaseUntil <= now || worker.state === 'failed') return { ok: false, code: 'WORKER_LEASE_EXPIRED' };
    if (worker.active) return { ok: false, code: 'WORKER_ALREADY_ACTIVE' };
    for (const queuedTask of this.tasks.values()) {
      for (const queuedRole of queuedTask.roles) {
        const claimant = queuedRole.state === 'assigned' ? this.fleet.online.get(queuedRole.workerId) : null;
        if (queuedRole.state === 'assigned'
            && (!claimant || claimant.leaseUntil <= now || claimant.activeTaskId !== queuedTask.id + ':' + queuedRole.roleId)) {
          queuedRole.state = 'pending';
          queuedRole.workerId = null;
          this.record(queuedTask.id, 'role_claim_recovered', 'Role ' + queuedRole.roleId + ' returned to the queue after an incomplete claim', 'coordinator');
        }
      }
    }
    const task = [...this.tasks.values()].find(item =>
      item.gate.decision === DECISIONS.ALLOW
      && item.roles.some(role => role.roleId === worker.roleId && role.state === 'pending'));
    if (!task) return { ok: false, code: 'NO_ELIGIBLE_TASK' };
    const role = task.roles.find(item => item.roleId === worker.roleId);
    const assigned = this.fleet.claim(workerId, { id: task.id + ':' + role.roleId, roleId: role.roleId });
    if (!assigned.ok) return assigned;
    role.state = 'assigned';
    role.workerId = workerId;
    try {
      this.record(task.id, 'role_claim', 'Role ' + role.roleId + ' claimed by worker ' + workerId, workerId, task.payloadHash);
    } catch (error) {
      this.fleet.complete(workerId, { failed: true });
      role.state = 'pending';
      role.workerId = null;
      return { ok: false, code: error.code || 'EVIDENCE_WRITE_FAILED', message: error.message };
    }
    return { ok: true, taskId: task.id, roleId: role.roleId, payload: task.payload, payloadHash: task.payloadHash };
  }

  acknowledge(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, code: 'INVALID_ACK' };
    const { workerId, taskId, artifactHash, summary } = input;
    const task = this.tasks.get(taskId);
    const worker = this.fleet.online.get(workerId);
    if (!task) return { ok: false, code: 'UNKNOWN_TASK' };
    if (!worker || worker.activeTaskId !== task.id + ':' + worker.roleId) return { ok: false, code: 'TASK_NOT_CLAIMED_BY_WORKER' };
    if (worker.leaseUntil <= this.clock() || worker.state === 'failed') return { ok: false, code: 'WORKER_LEASE_EXPIRED' };
    if (typeof artifactHash !== 'string' || !HASH_RE.test(artifactHash)) return { ok: false, code: 'INVALID_ARTIFACT_HASH' };
    let safeSummary;
    try { safeSummary = boundedText(summary, 'summary', 1000); }
    catch (error) { return { ok: false, code: 'INVALID_SUMMARY', message: error.message }; }
    const role = task.roles.find(item => item.roleId === worker.roleId);
    if (!role || role.state !== 'assigned' || role.workerId !== workerId) return { ok: false, code: 'ROLE_ASSIGNMENT_MISMATCH' };
    try {
      this.record(task.id, 'role_ack', 'Role ' + role.roleId + ' acknowledgement summary sha256=' + hashText(safeSummary), workerId, artifactHash);
    } catch (error) {
      return { ok: false, code: error.code || 'EVIDENCE_WRITE_FAILED', message: error.message };
    }
    role.state = 'acked';
    role.artifactHash = artifactHash;
    this.fleet.complete(workerId);
    return { ok: true, taskId: task.id, roleId: role.roleId, acknowledged: true };
  }

  crossCheck(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, code: 'INVALID_REVIEW' };
    const { taskId, reviewerId, targetRoleId, verdict, score, summary } = input;
    const task = this.tasks.get(taskId);
    const reviewer = this.fleet.online.get(reviewerId);
    if (!task) return { ok: false, code: 'UNKNOWN_TASK' };
    if (!reviewer || !REVIEW_ROLES.includes(reviewer.roleId)) return { ok: false, code: 'REVIEWER_ROLE_REQUIRED' };
    if (reviewer.leaseUntil <= this.clock() || reviewer.state === 'failed') return { ok: false, code: 'WORKER_LEASE_EXPIRED' };
    if (reviewer.active) return { ok: false, code: 'WORKER_ALREADY_ACTIVE' };
    if (reviewerId === task.roles.find(role => role.roleId === targetRoleId)?.workerId) return { ok: false, code: 'SELF_REVIEW_DENIED' };
    const target = task.roles.find(role => role.roleId === targetRoleId);
    const reviewerContribution = task.roles.find(role => role.roleId === reviewer.roleId);
    if (!target || target.state !== 'acked' || !reviewerContribution || reviewerContribution.state !== 'acked') {
      return { ok: false, code: 'REVIEW_ARTIFACTS_REQUIRED' };
    }
    if (reviewerContribution.workerId !== reviewerId) return { ok: false, code: 'REVIEWER_CONTRIBUTION_MISMATCH' };
    if (!['true', 'false', 'unknown'].includes(verdict) || !Number.isInteger(score) || score < 0 || score > 100) {
      return { ok: false, code: 'INVALID_REVIEW' };
    }
    if (task.reviews.some(review => review.reviewerRole === reviewer.roleId)) return { ok: false, code: 'DUPLICATE_REVIEW' };
    let safeSummary;
    try { safeSummary = boundedText(summary, 'summary', 1000); }
    catch (error) { return { ok: false, code: 'INVALID_SUMMARY', message: error.message }; }
    try {
      this.record(task.id, 'cross_check', reviewer.roleId + ' reviewed ' + targetRoleId + ': ' + verdict + '; score=' + score + '; summarySha256=' + hashText(safeSummary), reviewerId, target.artifactHash);
    } catch (error) {
      return { ok: false, code: error.code || 'EVIDENCE_WRITE_FAILED', message: error.message };
    }
    task.reviews.push({ reviewerRole: reviewer.roleId, reviewerId, targetRoleId, verdict, score });
    return { ok: true, reviewCount: task.reviews.length };
  }

  grade(taskId) {
    const task = this.tasks.get(taskId);
    if (!task) return { ok: false, code: 'UNKNOWN_TASK' };
    const complete = task.roles.every(role => role.state === 'acked')
      && REVIEW_ROLES.every(roleId => task.reviews.some(review => review.reviewerRole === roleId));
    const verdicts = task.reviews.map(review => review.verdict);
    const score = task.reviews.length ? Math.round(task.reviews.reduce((sum, review) => sum + review.score, 0) / task.reviews.length) : null;
    const grade = verdicts.includes('false') || (complete && score < 80) ? 'false'
      : !complete || verdicts.includes('unknown') ? 'unknown'
        : 'true';
    try {
      this.record(task.id, 'cross_check_grade', 'Independent review grade: ' + grade + '; score=' + (score === null ? 'not_available' : score), 'coordinator');
    } catch (error) {
      return { ok: false, code: error.code || 'EVIDENCE_WRITE_FAILED', message: error.message };
    }
    return { ok: true, grade, score, requiredReviews: REVIEW_ROLES.length, reviewCount: task.reviews.length };
  }

  metrics() {
    const tasks = [...this.tasks.values()];
    return {
      tasksAdmitted: tasks.filter(task => task.gate.decision === DECISIONS.ALLOW).length,
      tasksAbstained: tasks.filter(task => task.gate.decision === DECISIONS.ABSTAIN).length,
      tasksDenied: tasks.filter(task => task.gate.decision === DECISIONS.DENY).length,
      roleTasksPending: tasks.reduce((sum, task) => sum + task.roles.filter(role => role.state === 'pending').length, 0),
      roleTasksAcknowledged: tasks.reduce((sum, task) => sum + task.roles.filter(role => role.state === 'acked').length, 0),
      crossChecks: tasks.reduce((sum, task) => sum + task.reviews.length, 0)
    };
  }

  sweep() {
    const result = this.fleet.sweep();
    let reclaimed = 0;
    for (const task of this.tasks.values()) {
      for (const role of task.roles) {
        const worker = role.state === 'assigned' ? this.fleet.online.get(role.workerId) : null;
        if (role.state === 'assigned' && (!worker || worker.state === 'failed')) {
          role.state = 'pending';
          role.workerId = null;
          reclaimed++;
          this.record(task.id, 'role_lease_expired', 'Role ' + role.roleId + ' returned to admission queue after lease expiry', 'coordinator');
        }
      }
    }
    return { ...result, reclaimedRoleTasks: reclaimed };
  }
}

module.exports = { ALLOWED_ACTIONS, REVIEW_ROLES, SwarmCoordinator };
