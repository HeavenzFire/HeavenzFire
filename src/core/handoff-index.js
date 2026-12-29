'use strict';

const crypto = require('node:crypto');
const VERSION = 'HandoffAuditIndex v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze(['indexId','commitSha','sealHash','auditHash','seq','decision','timestamp']);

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
    auditHash: input.auditHash,
    seq: input.seq,
    decision: input.decision,
    timestamp: input.timestamp
  };
}

function unsignedPayload(index) {
  const { signature, ...unsigned } = index;
  return unsigned;
}

function canonicalPayload(index) {
  return Buffer.from(canonical({ version: VERSION, ...unsignedPayload(index) }), 'utf8');
}

function validMetadata(input) {
  return !!input && typeof input === 'object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha || '') &&
    HASH.test(input.sealHash || '') &&
    HASH.test(input.auditHash || '') &&
    Number.isSafeInteger(input.seq) && input.seq > 0 &&
    ['ok', 'hold'].includes(input.decision) &&
    typeof input.timestamp === 'string' &&
    Number.isFinite(Date.parse(input.timestamp));
}

function build(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('handoff_audit_index_metadata_invalid');
  const identity = identityPayload(input);
  const payload = { indexId: sha256(identity), ...identity };
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return {
    ...payload,
    signature: crypto.sign(null, canonicalPayload(payload), key).toString('base64')
  };
}

function verifySignature(index, publicKey) {
  try {
    if (!index || typeof index.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(index.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== index.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, canonicalPayload(index), key, signature);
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

function verify(index, options = {}) {
  if (!index || typeof index !== 'object' || Array.isArray(index)) {
    return outcome('invalid', 'handoff_audit_index_schema_invalid');
  }
  const keys = Object.keys(index).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof index.indexId !== 'string' || !HASH.test(index.indexId) ||
      !validMetadata(index) || typeof index.signature !== 'string') {
    return outcome('invalid', 'handoff_audit_index_schema_invalid');
  }
  if (index.indexId !== sha256(identityPayload(index))) {
    return outcome('invalid', 'handoff_audit_index_hash_mismatch');
  }
  if (!verifySignature(index, options.publicKey)) {
    return outcome('invalid', 'handoff_audit_index_signature_invalid');
  }
  const details = {
    indexId: index.indexId,
    commitSha: index.commitSha,
    sealHash: index.sealHash,
    auditHash: index.auditHash,
    seq: index.seq
  };
  if (index.decision === 'hold') return outcome('hold', 'handoff_audit_index_hold', details);
  return outcome('ok', 'handoff_audit_index_verified', details);
}

module.exports = {
  VERSION, FIELDS, canonical, sha256, canonicalPayload,
  build, verifySignature, verify
};
