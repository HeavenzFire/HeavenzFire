'use strict';

const crypto = require('node:crypto');

const VERSION = 'MergeLock v1';
const FIELDS = [
  'lockId',
  'prNumber',
  'baseSha',
  'headSha',
  'ownerDotId',
  'expiresAt',
  'conflictFiles',
  'decision',
  'timestamp'
];

function canonicalPayload(lock) {
  const payload = { version: VERSION };
  for (const field of FIELDS) payload[field] = lock[field];
  return Buffer.from(JSON.stringify(payload), 'utf8');
}

function canonicalHash(lock) {
  return crypto.createHash('sha256').update(canonicalPayload(lock)).digest();
}

function isHex64(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
}

function validTimestamp(value) {
  return typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function validateShape(lock) {
  if (!lock || typeof lock !== 'object' || Array.isArray(lock)) {
    return 'lock must be an object';
  }
  if (lock.version !== VERSION) return 'unsupported merge lock version';
  for (const field of ['lockId', 'ownerDotId', 'signature']) {
    if (typeof lock[field] !== 'string' || lock[field].length === 0) {
      return field + ' must be a non-empty string';
    }
  }
  if (!Number.isSafeInteger(lock.prNumber) || lock.prNumber < 1) {
    return 'prNumber must be a positive safe integer';
  }
  if (!isHex64(lock.baseSha) || !isHex64(lock.headSha)) {
    return 'baseSha and headSha must be 64-character SHA-256 hex digests';
  }
  if (!validTimestamp(lock.expiresAt) || !validTimestamp(lock.timestamp)) {
    return 'expiresAt and timestamp must be UTC ISO-8601 timestamps';
  }
  if (!Array.isArray(lock.conflictFiles) ||
      lock.conflictFiles.some(file => typeof file !== 'string' || file.length === 0)) {
    return 'conflictFiles must be an array of non-empty paths';
  }
  if (lock.decision !== 'acquire' && lock.decision !== 'hold') {
    return 'decision must be acquire or hold';
  }
  if (FIELDS.some(field => lock[field] === undefined)) return 'missing canonical field';
  return null;
}

function verifySignature(lock, publicKey) {
  if (!publicKey) return false;
  try {
    const signature = Buffer.from(lock.signature, 'base64');
    if (signature.length !== 64) return false;
    return crypto.verify(null, canonicalHash(lock), publicKey, signature);
  } catch {
    return false;
  }
}

function evaluate(lock, options = {}) {
  const invalid = validateShape(lock);
  if (invalid) return { ok: false, decision: 'invalid', reason: invalid, exitCode: 2 };

  const signatureValid = verifySignature(lock, options.publicKey);
  const now = options.now === undefined ? Date.now() : new Date(options.now).getTime();
  if (!Number.isFinite(now)) {
    return { ok: false, decision: 'invalid', reason: 'now must be a valid date or timestamp', exitCode: 2 };
  }

  const reasons = [];
  if (!signatureValid) reasons.push('signature invalid');
  if (lock.conflictFiles.length > 0) reasons.push('merge conflicts present');
  if (Date.parse(lock.expiresAt) <= now) reasons.push('lock expired');
  if (lock.decision !== 'acquire') reasons.push('lock owner requested hold');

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
    decision: 'acquire',
    reason: 'signature valid; no conflicts; lock unexpired',
    signatureValid: true,
    exitCode: 0
  };
}

function sign(lock, privateKey) {
  return crypto.sign(null, canonicalHash(lock), privateKey).toString('base64');
}

module.exports = {
  VERSION,
  FIELDS,
  canonicalPayload,
  canonicalHash,
  evaluate,
  sign
};
