'use strict';

const crypto = require('node:crypto');
const VERSION = 'AuditParityReceipt v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze(['receiptId', 'commitSha', 'indexHash', 'parityScore', 'decision', 'timestamp']);
const THRESHOLD = 0.90;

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
    indexHash: input.indexHash,
    parityScore: input.parityScore,
    decision: input.decision,
    timestamp: input.timestamp
  };
}

function unsignedPayload(receipt) {
  const { signature, ...unsigned } = receipt;
  return unsigned;
}

function canonicalPayload(receipt) {
  return Buffer.from(canonical({ version: VERSION, ...unsignedPayload(receipt) }), 'utf8');
}

function validMetadata(input) {
  return !!input && typeof input === 'object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha || '') &&
    HASH.test(input.indexHash || '') &&
    typeof input.parityScore === 'number' && Number.isFinite(input.parityScore) &&
    input.parityScore >= 0 && input.parityScore <= 1 &&
    ['ok', 'hold'].includes(input.decision) &&
    typeof input.timestamp === 'string' &&
    Number.isFinite(Date.parse(input.timestamp));
}

function build(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('audit_parity_receipt_metadata_invalid');
  const identity = identityPayload(input);
  const payload = { receiptId: sha256(identity), ...identity };
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return {
    ...payload,
    signature: crypto.sign(null, canonicalPayload(payload), key).toString('base64')
  };
}

function verifySignature(receipt, publicKey) {
  try {
    if (!receipt || typeof receipt.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(receipt.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== receipt.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, canonicalPayload(receipt), key, signature);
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

function verify(receipt, options = {}) {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) {
    return outcome('invalid', 'audit_parity_receipt_schema_invalid');
  }
  const keys = Object.keys(receipt).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof receipt.receiptId !== 'string' || !HASH.test(receipt.receiptId) ||
      !validMetadata(receipt) || typeof receipt.signature !== 'string') {
    return outcome('invalid', 'audit_parity_receipt_schema_invalid');
  }
  if (receipt.receiptId !== sha256(identityPayload(receipt))) {
    return outcome('invalid', 'audit_parity_receipt_hash_mismatch');
  }
  if (!verifySignature(receipt, options.publicKey)) {
    return outcome('invalid', 'audit_parity_receipt_signature_invalid');
  }
  const details = {
    receiptId: receipt.receiptId,
    commitSha: receipt.commitSha,
    indexHash: receipt.indexHash,
    parityScore: receipt.parityScore
  };
  if (receipt.decision === 'hold' || receipt.parityScore < THRESHOLD) {
    return outcome('hold', 'audit_parity_below_threshold', details);
  }
  return outcome('ok', 'audit_parity_receipt_verified', details);
}

module.exports = {
  VERSION, FIELDS, THRESHOLD, canonical, sha256, canonicalPayload,
  build, verifySignature, verify
};
