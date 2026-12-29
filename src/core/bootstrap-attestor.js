'use strict';

const crypto = require('node:crypto');

const COMMIT = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;
const MAX_BOOT_TIME_MS = 30000;
const MAX_ACTIVE_DOTS = 10000;
const REQUIRED_KEYS = [
  'version', 'activeDots', 'attestationId', 'bootTimeMs', 'checkpointHash', 'commitSha',
  'decision', 'nodeVersion', 'platform', 'releasePackHash', 'signature', 'timestamp'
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

function unsignedPayload(attestation) {
  const { signature, ...payload } = attestation;
  return payload;
}

function identityPayload(attestation) {
  const { attestationId, signature, ...payload } = attestation;
  return payload;
}

function signPayload(payload, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return crypto.sign(null, Buffer.from(canonical(payload)), key).toString('base64');
}

function create(input, privateKey) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('attestation_input_invalid');
  }
  const payload = {
    version: 1,
    commitSha: input.commitSha,
    releasePackHash: input.releasePackHash,
    checkpointHash: input.checkpointHash,
    nodeVersion: input.nodeVersion,
    platform: input.platform,
    bootTimeMs: input.bootTimeMs,
    activeDots: input.activeDots,
    decision: input.activeDots > MAX_ACTIVE_DOTS ? 'hold' : 'ready',
    timestamp: input.timestamp
  };
  validatePayload({ ...payload, attestationId: '0'.repeat(64), signature: 'pending' });
  payload.attestationId = sha256(payload);
  return { ...payload, signature: signPayload(payload, privateKey) };
}

function invalid(reason) {
  return { ok: false, decision: 'invalid', reason, exitCode: 2 };
}

function evaluate(attestation, options = {}) {
  if (!attestation || typeof attestation !== 'object' || Array.isArray(attestation)) {
    return invalid('attestation_shape_invalid');
  }
  try {
    const keys = Object.keys(attestation).sort();
    if (canonical(keys) !== canonical(REQUIRED_KEYS) || attestation.version !== 1) {
      return invalid('attestation_fields_invalid');
    }
    validatePayload(attestation);
    if (options.expectedCommitSha &&
        (!COMMIT.test(options.expectedCommitSha) || attestation.commitSha !== options.expectedCommitSha)) {
      return invalid('commit_mismatch');
    }
    if (!options.publicKey) return invalid('public_key_missing');
    const signature = Buffer.from(attestation.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== attestation.signature) {
      return invalid('signature_invalid');
    }
    const publicKey = options.publicKey.type === 'public'
      ? options.publicKey : crypto.createPublicKey(options.publicKey);
    if (publicKey.asymmetricKeyType !== 'ed25519' ||
        !crypto.verify(null, Buffer.from(canonical(unsignedPayload(attestation))), publicKey, signature)) {
      return invalid('signature_invalid');
    }
    if (attestation.attestationId !== sha256(identityPayload(attestation))) {
      return invalid('attestation_id_mismatch');
    }
    if (attestation.bootTimeMs > MAX_BOOT_TIME_MS) {
      return invalid('boot_time_exceeds_limit');
    }
    if (attestation.activeDots > MAX_ACTIVE_DOTS || attestation.decision === 'hold') {
      return {
        ok: false, decision: 'hold', reason: 'active_dot_limit_exceeded',
        exitCode: 1, attestationId: attestation.attestationId
      };
    }
    return {
      ok: true, decision: 'ready', reason: 'bootstrap_attested',
      exitCode: 0, attestationId: attestation.attestationId,
      commitSha: attestation.commitSha, bootTimeMs: attestation.bootTimeMs,
      activeDots: attestation.activeDots
    };
  } catch (error) {
    return invalid(error.message || 'attestation_invalid');
  }
}

function validatePayload(attestation) {
  if (!attestation || attestation.version !== 1 ||
      !COMMIT.test(attestation.commitSha || '') ||
      !HASH.test(attestation.releasePackHash || '') ||
      !HASH.test(attestation.checkpointHash || '') ||
      typeof attestation.nodeVersion !== 'string' || !attestation.nodeVersion.trim() ||
      attestation.nodeVersion.length > 128 ||
      typeof attestation.platform !== 'string' || !attestation.platform.trim() ||
      attestation.platform.length > 128 ||
      !Number.isSafeInteger(attestation.bootTimeMs) || attestation.bootTimeMs < 0 ||
      !Number.isSafeInteger(attestation.activeDots) || attestation.activeDots < 0 ||
      !['ready', 'hold'].includes(attestation.decision) ||
      typeof attestation.timestamp !== 'string' ||
      !Number.isFinite(Date.parse(attestation.timestamp)) ||
      new Date(attestation.timestamp).toISOString() !== attestation.timestamp ||
      typeof attestation.attestationId !== 'string' || !HASH.test(attestation.attestationId) ||
      typeof attestation.signature !== 'string' || !attestation.signature) {
    throw new TypeError('attestation_metadata_invalid');
  }
  const expectedDecision = attestation.activeDots > MAX_ACTIVE_DOTS ? 'hold' : 'ready';
  if (attestation.decision !== expectedDecision) throw new TypeError('decision_mismatch');
}

module.exports = {
  canonical, sha256, create, evaluate, signPayload, unsignedPayload,
  MAX_BOOT_TIME_MS, MAX_ACTIVE_DOTS
};
