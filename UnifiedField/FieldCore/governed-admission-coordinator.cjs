'use strict';

// The sole governed admission boundary. This module authorizes admission only;
// it never invokes workers, performs external effects, or marks a task running.
const crypto = require('node:crypto');
const {
  validateTaskRecord
} = require('./shared-task-contract.cjs');
const {
  RISK,
  evaluateAutonomyAdmission
} = require('./autonomy-core.cjs');
const {
  appendEvidence,
  verifyLedger
} = require('./evidence-ledger.cjs');
const { canonical } = require('./ed25519-approval-broker.cjs');

const SCHEMA = 'heavenzfire.governed-admission.v1';
function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function taskDigest(taskRecord) {
  validateTaskRecord(taskRecord);
  return sha256(canonical(taskRecord));
}

function decisionEnvelope({ taskId, action, decision, reasons, riskClass, approvalId = null, evidenceHead = null }) {
  return Object.freeze({
    schema: SCHEMA,
    taskId,
    action,
    decision,
    label: decision === 1 ? 'allow' : decision === -1 ? 'deny' : 'abstain',
    reasons: Object.freeze([...new Set(reasons)].sort()),
    riskClass,
    approvalId,
    evidenceHead
  });
}

function createGovernedAdmissionCoordinator({
  approvalVerifier = null,
  ledgerPath,
  safety,
  budget,
  estimated,
  policy
} = {}) {
  if (typeof ledgerPath !== 'string' || !ledgerPath.trim()) {
    throw new TypeError('ledgerPath_required');
  }
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    throw new TypeError('policy_required');
  }

  // Verify the ledger before accepting any new admission decision.
  verifyLedger(ledgerPath);

  async function admit({ taskRecord, action, riskClass, evidence, approvalEvidence = null } = {}) {
    validateTaskRecord(taskRecord);
    if (taskRecord.status !== 'proposed' || taskRecord.approvalState !== 'pending') {
      return decisionEnvelope({
        taskId: taskRecord.taskId,
        action,
        decision: -1,
        reasons: ['task_not_in_proposed_pending_state'],
        riskClass
      });
    }
    if (typeof action !== 'string' || !action.trim()) {
      return decisionEnvelope({
        taskId: taskRecord.taskId,
        action: null,
        decision: -1,
        reasons: ['invalid_action'],
        riskClass
      });
    }

    const subject = {
      taskId: taskRecord.taskId,
      action,
      taskDigest: taskDigest(taskRecord)
    };
    let approval = { status: 'not_required' };
    let approvalId = null;
    const approvalRequired = ![RISK.READ_ONLY, RISK.COMPUTE].includes(riskClass);

    const admissionInput = {
      action,
      taskId: taskRecord.taskId,
      riskClass,
      policy,
      evidence: evidence || { status: 'not_run', refs: [] },
      approval,
      safety,
      budget,
      estimated
    };

    // Check every non-approval gate before consuming a one-time signature.
    // A valid approval must not be burned because evidence, isolation, or
    // resource constraints are still incomplete.
    const preflight = evaluateAutonomyAdmission({
      ...admissionInput,
      approval: approvalRequired ? { status: 'pending' } : approval
    });
    const awaitingOnlyApproval = preflight.decision === 0
      && preflight.reasons.length === 1
      && preflight.reasons[0] === 'approval_pending';

    if (approvalRequired && approvalEvidence && typeof approvalVerifier === 'function'
        && awaitingOnlyApproval) {
      try {
        const verified = await approvalVerifier({
          action,
          subject,
          evidence: approvalEvidence
        });
        if (!verified || verified.approved !== true || typeof verified.approvalId !== 'string') {
          approval = { status: 'pending' };
        } else {
          approval = {
            status: 'approved',
            action,
            taskId: taskRecord.taskId
          };
          approvalId = verified.approvalId;
        }
      } catch (error) {
        approval = { status: 'rejected' };
      }
    }

    const admission = evaluateAutonomyAdmission({
      ...admissionInput,
      approval
    });

    const recorded = appendEvidence(ledgerPath, {
      taskId: taskRecord.taskId,
      kind: 'governed_admission_decision',
      summary: 'Admission decision ' + admission.label + ': ' + admission.reasons.join(', '),
      actor: 'unified-field-governed-admission-coordinator',
      observedAt: new Date().toISOString(),
      artifactSha256: sha256(canonical({
        taskId: taskRecord.taskId,
        action,
        riskClass,
        evidence: evidence || { status: 'not_run', refs: [] },
        approvalId,
        decision: admission.decision,
        reasons: admission.reasons
      }))
    });

    return decisionEnvelope({
      taskId: taskRecord.taskId,
      action,
      decision: admission.decision,
      reasons: admission.reasons,
      riskClass,
      approvalId,
      evidenceHead: recorded.entryHash
    });
  }

  return Object.freeze({
    admit,
    verifyEvidenceLedger: () => verifyLedger(ledgerPath)
  });
}

module.exports = { SCHEMA, taskDigest, createGovernedAdmissionCoordinator };
