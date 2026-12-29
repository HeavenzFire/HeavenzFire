'use strict';

const crypto = require('node:crypto');
const VERSION = 'HandoffAttestation v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze([
  'attestationId', 'commitSha', 'receiptHash', 'operatorHash', 'decision', 'timestamp'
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
    receiptHash: input.receiptHash,
    operatorHash: input.operatorHash,
    decision: input.decision,
    timestamp: input.timestamp
  };
}

function unsignedPayload(attestation) {
  const { signature, ...unsigned } = attestation;
  return unsigned;
}

function canonicalPayload(attestation) {
  return Buffer.from(canonical({ version: VERSION, ...unsignedPayload(attestation) }), 'utf8');
}

function validMetadata(input) {
  return !!input && typeof input === 'object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha || '') &&
    HASH.test(input.receiptHash || '') &&
    HASH.test(input.operatorHash || '') &&
    ['attest', 'hold'].includes(input.decision) &&
    typeof input.timestamp === 'string' &&
    Number.isFinite(Date.parse(input.timestamp));
}

function build(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('handoff_attestation_metadata_invalid');
  if (!privateKey) throw new TypeError('private_key_required');
  const identity = identityPayload(input);
  const payload = { attestationId: sha256(identity), ...identity };
  const key = privateKey.type === 'private' ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return {
    ...payload,
    signature: crypto.sign(null, canonicalPayload(payload), key).toString('base64')
  };
}

function verifySignature(attestation, publicKey) {
  try {
    if (!attestation || typeof attestation.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(attestation.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== attestation.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, canonicalPayload(attestation), key, signature);
  } catch {
    return false;
  }
}

function outcome(decision, reason, extra = {}) {
  return {
    ok: decision === 'attest',
    decision,
    reason,
    exitCode: decision === 'attest' ? 0 : decision === 'hold' ? 1 : 2,
    ...extra
  };
}

function verify(attestation, options = {}) {
  if (!attestation || typeof attestation !== 'object' || Array.isArray(attestation)) {
    return outcome('invalid', 'handoff_attestation_schema_invalid');
  }
  const keys = Object.keys(attestation).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof attestation.attestationId !== 'string' || !HASH.test(attestation.attestationId) ||
      !validMetadata(attestation) || typeof attestation.signature !== 'string') {
    return outcome('invalid', 'handoff_attestation_schema_invalid');
  }
  if (attestation.attestationId !== sha256(identityPayload(attestation))) {
    return outcome('invalid', 'handoff_attestation_id_mismatch');
  }
  if (!verifySignature(attestation, options.publicKey)) {
    return outcome('invalid', 'handoff_attestation_signature_invalid');
  }
  const details = {
    attestationId: attestation.attestationId,
    commitSha: attestation.commitSha,
    receiptHash: attestation.receiptHash,
    operatorHash: attestation.operatorHash
  };
  if (attestation.decision === 'hold') return outcome('hold', 'handoff_attestation_hold', details);
  return outcome('attest', 'handoff_attestation_verified', details);
}

module.exports = {
  VERSION, FIELDS, canonical, sha256, canonicalPayload,
  build, verifySignature, verify
};
