'use strict';

const crypto = require('node:crypto');
const VERSION = 'ManifestSealAnchor v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze([
  'anchorId', 'commitSha', 'sealHash', 'anchorHash', 'seq', 'decision', 'timestamp'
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
    sealHash: input.sealHash,
    seq: input.seq,
    decision: input.decision,
    timestamp: input.timestamp
  };
}

function unsignedPayload(anchor) {
  const { signature, ...unsigned } = anchor;
  return unsigned;
}

function canonicalPayload(anchor) {
  return Buffer.from(canonical({ version: VERSION, ...unsignedPayload(anchor) }), 'utf8');
}

function validMetadata(input) {
  return !!input && typeof input === 'object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha || '') &&
    HASH.test(input.sealHash || '') &&
    Number.isSafeInteger(input.seq) && input.seq > 0 &&
    ['ok', 'hold'].includes(input.decision) &&
    typeof input.timestamp === 'string' &&
    Number.isFinite(Date.parse(input.timestamp));
}

function build(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('manifest_seal_anchor_metadata_invalid');
  const identity = identityPayload(input);
  const anchorHash = sha256(identity);
  const anchorId = sha256({ ...identity, anchorHash });
  const payload = { anchorId, ...identity, anchorHash };
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return {
    ...payload,
    signature: crypto.sign(null, canonicalPayload(payload), key).toString('base64')
  };
}

function verifySignature(anchor, publicKey) {
  try {
    if (!anchor || typeof anchor.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(anchor.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== anchor.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, canonicalPayload(anchor), key, signature);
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

function verify(anchor, options = {}) {
  if (!anchor || typeof anchor !== 'object' || Array.isArray(anchor)) {
    return outcome('invalid', 'manifest_seal_anchor_schema_invalid');
  }
  const keys = Object.keys(anchor).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof anchor.anchorId !== 'string' || !HASH.test(anchor.anchorId) ||
      typeof anchor.anchorHash !== 'string' || !HASH.test(anchor.anchorHash) ||
      !validMetadata(anchor) || typeof anchor.signature !== 'string') {
    return outcome('invalid', 'manifest_seal_anchor_schema_invalid');
  }
  const identity = identityPayload(anchor);
  if (anchor.anchorHash !== sha256(identity)) {
    return outcome('invalid', 'manifest_seal_anchor_hash_mismatch');
  }
  if (anchor.anchorId !== sha256({ ...identity, anchorHash: anchor.anchorHash })) {
    return outcome('invalid', 'manifest_seal_anchor_id_mismatch');
  }
  if (!verifySignature(anchor, options.publicKey)) {
    return outcome('invalid', 'manifest_seal_anchor_signature_invalid');
  }
  const details = {
    anchorId: anchor.anchorId,
    commitSha: anchor.commitSha,
    sealHash: anchor.sealHash,
    anchorHash: anchor.anchorHash,
    seq: anchor.seq
  };
  if (anchor.decision === 'hold') return outcome('hold', 'manifest_seal_anchor_hold', details);
  return outcome('ok', 'manifest_seal_anchor_verified', details);
}

module.exports = {
  VERSION, FIELDS, canonical, sha256, canonicalPayload,
  build, verifySignature, verify
};
