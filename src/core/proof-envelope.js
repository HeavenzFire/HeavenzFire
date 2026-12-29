'use strict';

const crypto = require('node:crypto');

const VERSION = 'ProofEnvelope v1';
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze([
  'envelopeId', 'commitSha', 'releaseIndexHash', 'certificateHash',
  'receiptHash', 'decision', 'timestamp'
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
    releaseIndexHash: input.releaseIndexHash,
    certificateHash: input.certificateHash,
    receiptHash: input.receiptHash,
    decision: input.decision,
    timestamp: input.timestamp
  };
}

function unsignedPayload(envelope) {
  const { signature, ...unsigned } = envelope;
  return unsigned;
}

function signPayload(payload, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return crypto.sign(null, Buffer.from(canonical({ version: VERSION, ...payload }), 'utf8'), key).toString('base64');
}

function verifySignature(envelope, publicKey) {
  try {
    if (!envelope || typeof envelope.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(envelope.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== envelope.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, Buffer.from(canonical({ version: VERSION, ...unsignedPayload(envelope) }), 'utf8'), key, signature);
  } catch {
    return false;
  }
}

function validMetadata(input) {
  return input && typeof input === 'object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha || '') &&
    SHA256.test(input.releaseIndexHash || '') &&
    SHA256.test(input.certificateHash || '') &&
    SHA256.test(input.receiptHash || '') &&
    ['ok', 'hold'].includes(input.decision) &&
    typeof input.timestamp === 'string' &&
    Number.isFinite(Date.parse(input.timestamp));
}

function build(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('proof_envelope_metadata_invalid');
  const identity = identityPayload(input);
  const payload = { envelopeId: sha256(identity), ...identity };
  return { ...payload, signature: signPayload(payload, privateKey) };
}

function result(decision, reason, extra = {}) {
  return {
    ok: decision === 'ok',
    decision,
    reason,
    exitCode: decision === 'ok' ? 0 : decision === 'hold' ? 1 : 2,
    ...extra
  };
}

function verify(envelope, publicKey) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    return result('invalid', 'proof_envelope_schema_invalid');
  }
  const keys = Object.keys(envelope).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof envelope.envelopeId !== 'string' || !SHA256.test(envelope.envelopeId) ||
      !validMetadata(envelope) || typeof envelope.signature !== 'string') {
    return result('invalid', 'proof_envelope_schema_invalid');
  }
  if (envelope.envelopeId !== sha256(identityPayload(envelope))) {
    return result('invalid', 'envelope_hash_mismatch');
  }
  if (!verifySignature(envelope, publicKey)) {
    return result('invalid', 'signature_invalid');
  }
  if (envelope.decision === 'hold') {
    return result('hold', 'proof_envelope_hold', {
      envelopeId: envelope.envelopeId, commitSha: envelope.commitSha
    });
  }
  return result('ok', 'proof_envelope_verified', {
    envelopeId: envelope.envelopeId, commitSha: envelope.commitSha
  });
}

module.exports = {
  VERSION, FIELDS, canonical, sha256, build, verify, verifySignature
};
