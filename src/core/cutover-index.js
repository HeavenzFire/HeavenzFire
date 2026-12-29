'use strict';

const crypto = require('node:crypto');

const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const MAX_RECEIPT_AGE_MS = 24 * 60 * 60 * 1000;
const MIN_READINESS_SCORE = 0.90;
const MAX_DRIFT_SCORE = 0.05;
const MIN_QUORUM_HEALTH = 0.67;
const HASH_FIELDS = ['receiptHash', 'checkpointHash', 'correlatorHash', 'quorumHash', 'driftHash'];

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

function unsignedPayload(index) {
  const { signature, ...unsigned } = index;
  return unsigned;
}

function verifySignature(index, publicKey) {
  try {
    if (typeof index.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(index.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== index.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, Buffer.from(canonical(unsignedPayload(index))), key, signature);
  } catch {
    return false;
  }
}

function signIndex(index, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  const unsigned = unsignedPayload(index);
  return {
    ...unsigned,
    signature: crypto.sign(null, Buffer.from(canonical(unsigned)), key).toString('base64')
  };
}

function result(decision, reason, extra = {}) {
  return {
    ok: decision === 'ready',
    decision,
    reason,
    exitCode: decision === 'ready' ? 0 : decision === 'hold' ? 1 : 2,
    ...extra
  };
}

function validTimestamp(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function evaluate(index, options = {}) {
  if (!index || typeof index !== 'object' || Array.isArray(index) ||
      index.version !== 1 ||
      typeof index.indexId !== 'string' || !index.indexId.trim() ||
      !COMMIT.test(index.commitSha || '') ||
      HASH_FIELDS.some(field => !SHA256.test(index[field] || '')) ||
      !Number.isFinite(index.readinessScore) ||
      index.readinessScore < 0 || index.readinessScore > 1 ||
      !['ready', 'hold'].includes(index.decision) ||
      !validTimestamp(index.timestamp) ||
      typeof index.signature !== 'string' ||
      !validTimestamp(options.receiptTimestamp) ||
      !Number.isFinite(options.driftScore) || options.driftScore < 0 ||
      !Number.isFinite(options.quorumHealth) || options.quorumHealth < 0 || options.quorumHealth > 1) {
    return result('invalid', 'index_or_evidence_invalid');
  }

  if (!verifySignature(index, options.publicKey)) {
    return result('invalid', 'signature_invalid');
  }

  const now = options.now === undefined ? Date.now() : options.now;
  if (!Number.isFinite(now)) return result('invalid', 'clock_invalid');
  const receiptTime = Date.parse(options.receiptTimestamp);
  const receiptAge = now - receiptTime;
  if (receiptAge < 0) return result('invalid', 'receipt_timestamp_in_future');
  if (receiptAge >= MAX_RECEIPT_AGE_MS) {
    return result('hold', 'receipt_expired', { receiptAgeMs: receiptAge });
  }
  if (index.readinessScore < MIN_READINESS_SCORE) {
    return result('hold', 'readiness_score_below_minimum', { readinessScore: index.readinessScore });
  }
  if (options.driftScore > MAX_DRIFT_SCORE) {
    return result('hold', 'drift_above_maximum', { driftScore: options.driftScore });
  }
  if (options.quorumHealth < MIN_QUORUM_HEALTH) {
    return result('hold', 'quorum_below_minimum', { quorumHealth: options.quorumHealth });
  }
  if (index.decision !== 'ready') {
    return result('invalid', 'decision_mismatch');
  }

  return result('ready', 'all_cutover_gates_satisfied', {
    indexId: index.indexId,
    commitSha: index.commitSha,
    indexHash: sha256(index),
    receiptAgeMs: receiptAge,
    readinessScore: index.readinessScore,
    driftScore: options.driftScore,
    quorumHealth: options.quorumHealth
  });
}

module.exports = {
  canonical, sha256, signIndex, verifySignature, evaluate,
  HASH_FIELDS, MAX_RECEIPT_AGE_MS, MIN_READINESS_SCORE,
  MAX_DRIFT_SCORE, MIN_QUORUM_HEALTH
};
