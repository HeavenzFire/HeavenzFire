'use strict';

const crypto = require('node:crypto');

const VERSION = 'BundleSeal v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze([
  'sealId', 'commitSha', 'parityHash', 'bundleHash',
  'fileCount', 'decision', 'timestamp'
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
    parityHash: input.parityHash,
    bundleHash: input.bundleHash,
    fileCount: input.fileCount,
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
  return input && typeof input === 'object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha || '') &&
    HASH.test(input.parityHash || '') &&
    HASH.test(input.bundleHash || '') &&
    Number.isSafeInteger(input.fileCount) && input.fileCount >= 0 &&
    ['ok', 'hold'].includes(input.decision) &&
    typeof input.timestamp === 'string' && Number.isFinite(Date.parse(input.timestamp));
}

function build(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('bundle_seal_metadata_invalid');
  const identity = identityPayload(input);
  const payload = { sealId: sha256(identity), ...identity };
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  const signature = crypto.sign(null, canonicalPayload(payload), key).toString('base64');
  return { ...payload, signature };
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
    ok: decision === 'ok',
    decision,
    reason,
    exitCode: decision === 'ok' ? 0 : decision === 'hold' ? 1 : 2,
    ...extra
  };
}

function verify(seal, options = {}) {
  if (!seal || typeof seal !== 'object' || Array.isArray(seal)) {
    return outcome('invalid', 'bundle_seal_schema_invalid');
  }
  const keys = Object.keys(seal).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof seal.sealId !== 'string' || !HASH.test(seal.sealId) ||
      !validMetadata(seal) || typeof seal.signature !== 'string') {
    return outcome('invalid', 'bundle_seal_schema_invalid');
  }
  if (seal.sealId !== sha256(identityPayload(seal))) {
    return outcome('invalid', 'bundle_seal_hash_mismatch');
  }
  if (!verifySignature(seal, options.publicKey)) {
    return outcome('invalid', 'bundle_seal_signature_invalid');
  }
  const details = {
    sealId: seal.sealId,
    commitSha: seal.commitSha,
    parityHash: seal.parityHash,
    bundleHash: seal.bundleHash,
    fileCount: seal.fileCount
  };
  if (seal.decision === 'hold' || seal.fileCount === 0) {
    return outcome('hold', seal.fileCount === 0 ? 'bundle_empty' : 'bundle_seal_hold', details);
  }
  return outcome('ok', 'bundle_seal_verified', details);
}

module.exports = {
  VERSION, FIELDS, canonical, sha256, canonicalPayload,
  build, verifySignature, verify
};
