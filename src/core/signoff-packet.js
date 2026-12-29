'use strict';

const crypto = require('node:crypto');

const VERSION = 'SignoffPacket v1';
const HASH_FIELDS = ['mergeLockHash', 'cutoverHash', 'releasePackHash'];
const FIELDS = [
  'packetId', 'commitSha', 'mergeLockHash', 'cutoverHash', 'releasePackHash',
  'testsPassed', 'testsFailed', 'ciStatus', 'decision', 'timestamp'
];
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const CI_STATES = new Set(['queued', 'in_progress', 'success', 'failure', 'cancelled', 'unknown']);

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

function unsignedPayload(packet) {
  const { signature, ...unsigned } = packet;
  return { version: VERSION, ...unsigned };
}

function canonicalPayload(packet) {
  return Buffer.from(canonical(unsignedPayload(packet)), 'utf8');
}

function sha256(value) {
  return crypto.createHash('sha256').update(
    Buffer.isBuffer(value) ? value : Buffer.from(canonical(value), 'utf8')
  ).digest('hex');
}

function verifySignature(packet, publicKey) {
  try {
    if (typeof packet.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(packet.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== packet.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, canonicalPayload(packet), key, signature);
  } catch {
    return false;
  }
}

function signPacket(packet, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return {
    ...packet,
    signature: crypto.sign(null, canonicalPayload(packet), key).toString('base64')
  };
}

function result(decision, reason, extra = {}) {
  return {
    ok: decision === 'signoff',
    decision,
    reason,
    exitCode: decision === 'signoff' ? 0 : decision === 'hold' ? 1 : 2,
    ...extra
  };
}

function validTimestamp(value) {
  return typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function evaluate(packet, options = {}) {
  if (!packet || typeof packet !== 'object' || Array.isArray(packet) ||
      typeof packet.packetId !== 'string' || !packet.packetId.trim() ||
      !COMMIT.test(packet.commitSha || '') ||
      HASH_FIELDS.some(field => !SHA256.test(packet[field] || '')) ||
      !Number.isSafeInteger(packet.testsPassed) || packet.testsPassed < 0 ||
      !Number.isSafeInteger(packet.testsFailed) || packet.testsFailed < 0 ||
      !CI_STATES.has(packet.ciStatus) ||
      !['signoff', 'hold'].includes(packet.decision) ||
      !validTimestamp(packet.timestamp) ||
      typeof packet.signature !== 'string') {
    return result('invalid', 'packet_schema_or_evidence_invalid');
  }

  if (!verifySignature(packet, options.publicKey)) {
    return result('invalid', 'signature_invalid');
  }

  if (packet.testsFailed > 0) {
    return result('hold', 'tests_failed', { testsPassed: packet.testsPassed, testsFailed: packet.testsFailed });
  }
  if (packet.testsPassed === 0) {
    return result('hold', 'no_tests_passed', { testsPassed: 0, testsFailed: 0 });
  }
  if (packet.decision !== 'signoff') {
    return result('hold', 'packet_requests_hold');
  }
  if (packet.ciStatus === 'failure' || packet.ciStatus === 'cancelled') {
    return result('hold', 'ci_not_successful', { ciStatus: packet.ciStatus });
  }

  return result('signoff', 'signed_evidence_valid', {
    packetId: packet.packetId,
    commitSha: packet.commitSha,
    testsPassed: packet.testsPassed,
    testsFailed: packet.testsFailed,
    ciStatus: packet.ciStatus,
    ciGreen: packet.ciStatus === 'success',
    packetHash: sha256(canonicalPayload(packet))
  });
}

module.exports = {
  VERSION, FIELDS, HASH_FIELDS, canonical, canonicalPayload, sha256,
  signPacket, verifySignature, evaluate
};
