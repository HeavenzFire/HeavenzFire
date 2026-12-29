'use strict';

const crypto = require('node:crypto');
const VERSION = 'AuditManifestSeal v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze([
  'sealId', 'commitSha', 'manifestHash', 'receiptHash', 'decision', 'timestamp'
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
    manifestHash: input.manifestHash,
    receiptHash: input.receiptHash,
    decision: input.decision,
    timestamp: input.timestamp
  };
}

function unsignedPayload(seal) {
  const { signature, ...unsigned } = seal;
  return unsigned;
}

function canonicalPayload(seal) {
  return Buffer.from(canonical({ version: VERSION, ...unsignedPayload(seal) }), 'utf8');
}

function validMetadata(input) {
  return !!input && typeof input === 'object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha || '') &&
    HASH.test(input.manifestHash || '') &&
    HASH.test(input.receiptHash || '') &&
    ['seal', 'hold'].includes(input.decision) &&
    typeof input.timestamp === 'string' &&
    Number.isFinite(Date.parse(input.timestamp));
}

function build(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('audit_manifest_seal_metadata_invalid');
  const identity = identityPayload(input);
  const payload = { sealId: sha256(identity), ...identity };
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return {
    ...payload,
    signature: crypto.sign(null, canonicalPayload(payload), key).toString('base64')
  };
}

function verifySignature(seal, publicKey) {
  try {
    if (!seal || typeof seal.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(seal.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== seal.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, canonicalPayload(seal), key, signature);
  } catch {
    return false;
  }
}

function outcome(decision, reason, extra = {}) {
  return {
    ok: decision === 'seal',
    decision,
    reason,
    exitCode: decision === 'seal' ? 0 : decision === 'hold' ? 1 : 2,
    ...extra
  };
}

function verify(seal, options = {}) {
  if (!seal || typeof seal !== 'object' || Array.isArray(seal)) {
    return outcome('invalid', 'audit_manifest_seal_schema_invalid');
  }
  const keys = Object.keys(seal).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof seal.sealId !== 'string' || !HASH.test(seal.sealId) ||
      !validMetadata(seal) || typeof seal.signature !== 'string') {
    return outcome('invalid', 'audit_manifest_seal_schema_invalid');
  }
  if (seal.sealId !== sha256(identityPayload(seal))) {
    return outcome('invalid', 'audit_manifest_seal_hash_mismatch');
  }
  if (!verifySignature(seal, options.publicKey)) {
    return outcome('invalid', 'audit_manifest_seal_signature_invalid');
  }
  const details = {
    sealId: seal.sealId,
    commitSha: seal.commitSha,
    manifestHash: seal.manifestHash,
    receiptHash: seal.receiptHash
  };
  if (seal.decision === 'hold') return outcome('hold', 'audit_manifest_seal_hold', details);
  return outcome('seal', 'audit_manifest_seal_verified', details);
}

module.exports = {
  VERSION, FIELDS, canonical, sha256, canonicalPayload,
  build, verifySignature, verify
};
