'use strict';

const crypto = require('node:crypto');

const COMMIT = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;
const FIELDS = [
  'action', 'commitSha', 'decision', 'dispatchId', 'promotionHash',
  'sentinelHash', 'severity', 'signature', 'timestamp'
].sort();

function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined || (typeof value === 'number' && !Number.isFinite(value))) {
      throw new TypeError('non_canonical_value');
    }
    return encoded;
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function sha256(value) {
  return crypto.createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}

function identityPayload(record) {
  const { dispatchId, signature, ...payload } = record;
  return payload;
}

function unsignedPayload(record) {
  const { signature, ...payload } = record;
  return payload;
}

function signPayload(payload, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new TypeError('private_key_must_be_ed25519');
  }
  return crypto.sign(null, Buffer.from(canonical(payload)), key).toString('base64');
}

function actionFor(severity) {
  if (severity >= 0.80) return 'rollback';
  if (severity >= 0.50) return 'page';
  return 'none';
}

function validateShape(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record) ||
      canonical(Object.keys(record).sort()) !== canonical(FIELDS) ||
      !COMMIT.test(record.commitSha || '') ||
      !HASH.test(record.sentinelHash || '') ||
      !HASH.test(record.promotionHash || '') ||
      !Number.isFinite(record.severity) || record.severity < 0 || record.severity > 1 ||
      !['rollback', 'page', 'none'].includes(record.action) ||
      !['dispatch', 'hold'].includes(record.decision) ||
      typeof record.timestamp !== 'string' ||
      !Number.isFinite(Date.parse(record.timestamp)) ||
      new Date(record.timestamp).toISOString() !== record.timestamp ||
      typeof record.dispatchId !== 'string' || !HASH.test(record.dispatchId) ||
      typeof record.signature !== 'string' || !record.signature) {
    throw new TypeError('incident_dispatch_invalid');
  }
}

function build(input, privateKey) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('incident_dispatch_input_invalid');
  }
  const action = actionFor(input.severity);
  const payload = {
    commitSha: input.commitSha,
    sentinelHash: input.sentinelHash,
    promotionHash: input.promotionHash,
    severity: input.severity,
    action,
    decision: input.decision || 'dispatch',
    timestamp: input.timestamp
  };
  const record = { ...payload, dispatchId: sha256(payload) };
  validateShape({ ...record, signature: 'pending' });
  return { ...record, signature: signPayload(record, privateKey) };
}

function result(decision, reason, record, extra = {}) {
  return {
    ok: decision === 'dispatch',
    decision,
    reason,
    action: record ? record.action : 'none',
    exitCode: decision === 'dispatch' ? 0 : decision === 'hold' ? 1 : 2,
    ...(record ? {
      dispatchId: record.dispatchId,
      commitSha: record.commitSha,
      severity: record.severity,
      sentinelHash: record.sentinelHash,
      promotionHash: record.promotionHash
    } : {}),
    ...extra
  };
}

function verifySignature(record, publicKey) {
  try {
    if (!publicKey || typeof record.signature !== 'string') return false;
    const signature = Buffer.from(record.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== record.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, Buffer.from(canonical(unsignedPayload(record))), key, signature);
  } catch {
    return false;
  }
}

function evaluate(record, options = {}) {
  try {
    validateShape(record);
    if (record.dispatchId !== sha256(identityPayload(record))) {
      return result('invalid', 'dispatch_id_mismatch');
    }
    if (options.expectedCommitSha &&
        (!COMMIT.test(options.expectedCommitSha) || record.commitSha !== options.expectedCommitSha)) {
      return result('invalid', 'commit_mismatch');
    }
    if (!verifySignature(record, options.publicKey)) {
      return result('invalid', 'signature_invalid');
    }
    if (record.action !== actionFor(record.severity)) {
      return result('invalid', 'severity_action_mismatch');
    }
    if (record.decision === 'hold') {
      return result('hold', 'signed_operator_hold', record);
    }
    if (record.decision !== 'dispatch') {
      return result('invalid', 'decision_mismatch');
    }
    if (record.severity >= 0.80) {
      return result('dispatch', 'rollback_threshold_and_evidence_verified', record);
    }
    if (record.severity >= 0.50) {
      return result('dispatch', 'page_threshold_and_evidence_verified', record);
    }
    return result('dispatch', 'below_dispatch_threshold', record);
  } catch (error) {
    return result('invalid', error.message || 'incident_dispatch_invalid');
  }
}

module.exports = {
  canonical, sha256, build, evaluate, actionFor, verifySignature,
  identityPayload, unsignedPayload, validateShape
};
