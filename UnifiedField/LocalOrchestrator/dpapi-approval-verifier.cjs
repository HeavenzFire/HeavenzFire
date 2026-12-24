'use strict';

const crypto = require('node:crypto');

const VERSION = 1;
const MAX_AGE_MS = 5 * 60 * 1000;
const FUTURE_SKEW_MS = 60 * 1000;

function canonicalApproval(evidence) {
  return [
    'HEAVENZFIRE_APPROVAL_V1',
    evidence.action,
    evidence.taskId,
    evidence.goalHash,
    evidence.approvalId,
    evidence.approvedBy,
    evidence.reason,
    evidence.issuedAt
  ].join('\n');
}

function decodeKey(encoded) {
  if (typeof encoded !== 'string' || !encoded.trim()) {
    throw new Error('approval_hmac_key_not_configured');
  }
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32) throw new Error('approval_hmac_key_must_be_32_bytes');
  return key;
}

function createDpapiApprovalVerifier(encodedKey, options = {}) {
  const key = decodeKey(encodedKey);
  const now = options.now || (() => Date.now());

  return async function verifyApproval({ action, subject, evidence }) {
    if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
      throw new Error('approval_evidence_invalid');
    }
    const fields = ['approvalId', 'approvedBy', 'reason', 'issuedAt', 'signature', 'taskId', 'goalHash', 'action'];
    for (const field of fields) {
      if (typeof evidence[field] !== 'string' || !evidence[field].trim()) {
        throw new Error('approval_evidence_field_invalid:' + field);
      }
    }
    if (evidence.version !== VERSION || evidence.action !== action ||
        action !== 'execute_task' ||
        evidence.taskId !== subject.taskId ||
        evidence.goalHash !== subject.goalHash ||
        !/^[a-f0-9]{64}$/.test(evidence.goalHash) ||
        !/^[0-9a-f-]{36}$/i.test(evidence.taskId) ||
        !/^[0-9a-f-]{36}$/i.test(evidence.approvalId) ||
        evidence.approvedBy.length > 128 ||
        evidence.reason.length > 1000 ||
        /[\r\n]/.test(evidence.approvedBy + evidence.reason)) {
      throw new Error('approval_evidence_context_mismatch');
    }

    const issued = Date.parse(evidence.issuedAt);
    const current = now();
    if (!Number.isFinite(issued) || issued > current + FUTURE_SKEW_MS || current - issued > MAX_AGE_MS) {
      throw new Error('approval_evidence_expired_or_not_yet_valid');
    }

    const supplied = Buffer.from(evidence.signature, 'base64url');
    const expected = crypto.createHmac('sha256', key)
      .update(canonicalApproval(evidence), 'utf8')
      .digest();
    if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
      throw new Error('approval_signature_invalid');
    }

    return {
      approved: true,
      approvalId: evidence.approvalId,
      approvedBy: evidence.approvedBy,
      reason: evidence.reason,
      method: 'dpapi-hmac-sha256-interactive',
      verifiedAt: new Date(current).toISOString()
    };
  };
}

function signApprovalEvidence(encodedKey, fields) {
  const key = decodeKey(encodedKey);
  const evidence = { version: VERSION, ...fields };
  evidence.signature = crypto.createHmac('sha256', key)
    .update(canonicalApproval(evidence), 'utf8')
    .digest('base64url');
  return evidence;
}

module.exports = { createDpapiApprovalVerifier, signApprovalEvidence, canonicalApproval, MAX_AGE_MS };
