'use strict';

const crypto = require('node:crypto');

const VERSION = 'HeartbeatReport v1';
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze([
  'heartbeatId', 'commitSha', 'closureHash', 'activeDots',
  'missedBeats', 'decision', 'timestamp'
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
    closureHash: input.closureHash,
    activeDots: input.activeDots,
    missedBeats: input.missedBeats,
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
    SHA256.test(input.closureHash || '') &&
    Number.isSafeInteger(input.activeDots) && input.activeDots >= 0 && input.activeDots <= 10000 &&
    Number.isSafeInteger(input.missedBeats) && input.missedBeats >= 0 &&
    ['healthy', 'alert'].includes(input.decision) &&
    input.decision === (input.missedBeats > 2 ? 'alert' : 'healthy') &&
    typeof input.timestamp === 'string' &&
    Number.isFinite(Date.parse(input.timestamp));
}

function signReport(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('heartbeat_metadata_invalid');
  const identity = identityPayload(input);
  const payload = { heartbeatId: sha256(identity), ...identity };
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
    ok: decision === 'healthy',
    decision,
    reason,
    exitCode: decision === 'healthy' ? 0 : decision === 'alert' ? 1 : 2,
    ...extra
  };
}

function evaluate(report, options = {}) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    return outcome('invalid', 'heartbeat_schema_invalid');
  }
  const keys = Object.keys(report).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof report.heartbeatId !== 'string' || !SHA256.test(report.heartbeatId) ||
      !validMetadata(report) || typeof report.signature !== 'string') {
    return outcome('invalid', 'heartbeat_schema_invalid');
  }
  if (report.heartbeatId !== sha256(identityPayload(report))) {
    return outcome('invalid', 'heartbeat_hash_mismatch');
  }
  if (!verifySignature(report, options.publicKey)) {
    return outcome('invalid', 'heartbeat_signature_invalid');
  }
  const details = {
    heartbeatId: report.heartbeatId,
    commitSha: report.commitSha,
    closureHash: report.closureHash,
    activeDots: report.activeDots,
    missedBeats: report.missedBeats
  };
  if (report.missedBeats > 2) return outcome('alert', 'missed_heartbeat_threshold_exceeded', details);
  return outcome('healthy', 'heartbeat_verified', details);
}

module.exports = {
  VERSION, FIELDS, canonical, sha256, canonicalPayload,
  signReport, verifySignature, evaluate
};
