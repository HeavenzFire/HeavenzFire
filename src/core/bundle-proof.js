'use strict';

const crypto = require('node:crypto');
const VERSION = 'ReleaseBundleProof v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze([
  'proofId', 'commitSha', 'attestationHash', 'bundleHash', 'decision', 'timestamp'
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
    attestationHash: input.attestationHash,
    bundleHash: input.bundleHash,
    decision: input.decision,
    timestamp: input.timestamp
  };
}

function unsignedPayload(proof) {
  const { signature, ...unsigned } = proof;
  return unsigned;
}

function canonicalPayload(proof) {
  return Buffer.from(canonical({ version: VERSION, ...unsignedPayload(proof) }), 'utf8');
}

function validMetadata(input) {
  return !!input && typeof input === 'object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha || '') &&
    HASH.test(input.attestationHash || '') &&
    HASH.test(input.bundleHash || '') &&
    ['ok', 'hold'].includes(input.decision) &&
    typeof input.timestamp === 'string' &&
    Number.isFinite(Date.parse(input.timestamp));
}

function build(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('release_bundle_proof_metadata_invalid');
  if (!privateKey) throw new TypeError('private_key_required');
  const identity = identityPayload(input);
  const payload = { proofId: sha256(identity), ...identity };
  const key = privateKey.type === 'private' ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return {
    ...payload,
    signature: crypto.sign(null, canonicalPayload(payload), key).toString('base64')
  };
}

function verifySignature(proof, publicKey) {
  try {
    if (!proof || typeof proof.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(proof.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== proof.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, canonicalPayload(proof), key, signature);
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

function verify(proof, options = {}) {
  if (!proof || typeof proof !== 'object' || Array.isArray(proof)) {
    return outcome('invalid', 'release_bundle_proof_schema_invalid');
  }
  const keys = Object.keys(proof).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof proof.proofId !== 'string' || !HASH.test(proof.proofId) ||
      !validMetadata(proof) || typeof proof.signature !== 'string') {
    return outcome('invalid', 'release_bundle_proof_schema_invalid');
  }
  if (proof.proofId !== sha256(identityPayload(proof))) {
    return outcome('invalid', 'release_bundle_proof_id_mismatch');
  }
  if (!verifySignature(proof, options.publicKey)) {
    return outcome('invalid', 'release_bundle_proof_signature_invalid');
  }
  const details = {
    proofId: proof.proofId,
    commitSha: proof.commitSha,
    attestationHash: proof.attestationHash,
    bundleHash: proof.bundleHash
  };
  if (proof.decision === 'hold') return outcome('hold', 'release_bundle_proof_hold', details);
  return outcome('ok', 'release_bundle_proof_verified', details);
}

module.exports = {
  VERSION, FIELDS, canonical, sha256, canonicalPayload,
  build, verifySignature, verify
};
