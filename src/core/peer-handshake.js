'use strict';

const crypto = require('node:crypto');

const VERSION = 'PeerHandshake v1';
const MAX_QUOTA = 0.74;
const FIELDS = [
  'handshakeId',
  'commitSha',
  'dispatchHash',
  'peerId',
  'capabilities',
  'quotaUsed',
  'decision',
  'timestamp'
];

function canonicalPayload(handshake) {
  const payload = { version: VERSION };
  for (const field of FIELDS) payload[field] = handshake[field];
  return Buffer.from(JSON.stringify(payload), 'utf8');
}

function canonicalHash(handshake) {
  return crypto.createHash('sha256').update(canonicalPayload(handshake)).digest();
}

function isHex64(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
}

function validateShape(handshake) {
  if (!handshake || typeof handshake !== 'object' || Array.isArray(handshake)) {
    return 'handshake must be an object';
  }
  if (handshake.version !== VERSION) return 'unsupported handshake version';
  for (const field of ['handshakeId', 'commitSha', 'dispatchHash', 'peerId', 'timestamp', 'signature']) {
    if (typeof handshake[field] !== 'string' || handshake[field].length === 0) {
      return field + ' must be a non-empty string';
    }
  }
  if (!isHex64(handshake.commitSha)) return 'commitSha must be a 64-character SHA-256 hex digest';
  if (!isHex64(handshake.dispatchHash)) return 'dispatchHash must be a 64-character SHA-256 hex digest';
  if (!Array.isArray(handshake.capabilities) ||
      handshake.capabilities.some(value => typeof value !== 'string' || value.length === 0)) {
    return 'capabilities must be an array of non-empty strings';
  }
  if (typeof handshake.quotaUsed !== 'number' ||
      !Number.isFinite(handshake.quotaUsed) ||
      handshake.quotaUsed < 0 || handshake.quotaUsed > 1) {
    return 'quotaUsed must be a finite number from 0 through 1';
  }
  if (handshake.decision !== 'accept' && handshake.decision !== 'hold') {
    return 'decision must be accept or hold';
  }
  if (FIELDS.some(field => handshake[field] === undefined)) return 'missing canonical field';
  return null;
}

function verifySignature(handshake, publicKey) {
  if (!publicKey) return false;
  try {
    const signature = Buffer.from(handshake.signature, 'base64');
    if (signature.length !== 64) return false;
    return crypto.verify(null, canonicalHash(handshake), publicKey, signature);
  } catch {
    return false;
  }
}

function evaluate(handshake, options = {}) {
  const invalid = validateShape(handshake);
  if (invalid) return { ok: false, decision: 'invalid', reason: invalid, exitCode: 2 };

  const signatureValid = verifySignature(handshake, options.publicKey);
  const reasons = [];
  if (!signatureValid) reasons.push('signature invalid');
  if (handshake.quotaUsed >= MAX_QUOTA) reasons.push('quota at or above 0.74');
  if (handshake.capabilities.length === 0) reasons.push('capabilities empty');
  if (handshake.decision !== 'accept') reasons.push('peer requested hold');

  if (reasons.length) {
    return {
      ok: false,
      decision: 'hold',
      reason: reasons.join('; '),
      signatureValid,
      exitCode: 1
    };
  }

  return {
    ok: true,
    decision: 'accept',
    reason: 'signature valid; capabilities present; quota below 0.74',
    signatureValid: true,
    exitCode: 0
  };
}

function sign(handshake, privateKey) {
  return crypto.sign(null, canonicalHash(handshake), privateKey).toString('base64');
}

module.exports = {
  VERSION,
  MAX_QUOTA,
  canonicalPayload,
  canonicalHash,
  evaluate,
  sign
};
