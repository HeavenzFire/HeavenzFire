'use strict';

const crypto = require('node:crypto');

const VERSION = 'SweepDigest v1';
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze([
  'digestId', 'commitSha', 'heartbeatHash', 'sweptCount',
  'retainedCount', 'decision', 'timestamp'
]);

function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined || (typeof value === 'number' && !Number.isFinite(value))) {
      throw new TypeError('non_canonical_value');
    }
    return encoded;
  }
  if (Array.isArray(value)) {
    const parts = [];
    for (let i = 0; i < value.length; i += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, i)) throw new TypeError('non_canonical_value');
      parts.push(canonical(value[i]));
    }
    return '[' + parts.join(',') + ']';
  }
  return '{' + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function sha256(value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(canonical(value), 'utf8');
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function identityPayload(input) {
  return {
    commitSha: input.commitSha,
    heartbeatHash: input.heartbeatHash,
    sweptCount: input.sweptCount,
    retainedCount: input.retainedCount,
    decision: input.decision,
    timestamp: input.timestamp
  };
}

function unsignedPayload(report) {
  const { signature, ...unsigned } = report;
  return unsigned;
}

function canonicalPayload(report) {
  const unsigned = unsignedPayload(report);
  return Buffer.from('{"version":' + JSON.stringify(VERSION) + ',' + canonical(unsigned).slice(1), 'utf8');
}

function validMetadata(input) {
  return input && typeof input === 'object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha || '') &&
    SHA256.test(input.heartbeatHash || '') &&
    Number.isSafeInteger(input.sweptCount) && input.sweptCount >= 0 &&
    Number.isSafeInteger(input.retainedCount) && input.retainedCount >= 0 &&
    ['ok', 'hold'].includes(input.decision) &&
    typeof input.timestamp === 'string' &&
    Number.isFinite(Date.parse(input.timestamp));
}

function build(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('sweep_digest_metadata_invalid');
  const identity = identityPayload(input);
  const payload = { digestId: sha256(identity), ...identity };
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  const signature = crypto.sign(null, canonicalPayload({ ...payload, signature: '' }), key).toString('base64');
  return { ...payload, signature };
}

function verifySignature(report, publicKey) {
  try {
    if (!report || typeof report.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(report.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== report.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, canonicalPayload(report), key, signature);
  } catch {
    return false;
  }
}

function outcome(decision, reason, extra = {}) {
  return {
    ok: decision === 'ok',
    decision,
    reason,
    exitCode: decision === 'ok' ? 0 : decision === 'hold' ? 1 : 2,
    ...extra
  };
}

function verify(report, options = {}) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    return outcome('invalid', 'sweep_digest_schema_invalid');
  }
  const keys = Object.keys(report).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof report.digestId !== 'string' || !SHA256.test(report.digestId) ||
      !validMetadata(report) || typeof report.signature !== 'string') {
    return outcome('invalid', 'sweep_digest_schema_invalid');
  }
  if (report.digestId !== sha256(identityPayload(report))) {
    return outcome('invalid', 'sweep_digest_hash_mismatch');
  }
  if (!verifySignature(report, options.publicKey)) {
    return outcome('invalid', 'sweep_digest_signature_invalid');
  }
  const details = {
    digestId: report.digestId,
    commitSha: report.commitSha,
    heartbeatHash: report.heartbeatHash,
    sweptCount: report.sweptCount,
    retainedCount: report.retainedCount
  };
  if (report.decision === 'hold') return outcome('hold', 'sweep_digest_hold', details);
  return outcome('ok', 'sweep_digest_verified', details);
}

module.exports = {
  VERSION, FIELDS, canonical, sha256, canonicalPayload,
  build, verifySignature, verify
};
