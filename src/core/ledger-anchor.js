'use strict';

const crypto = require('node:crypto');

const VERSION = 'LedgerAnchor v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze(['anchorId', 'commitSha', 'ledgerHash', 'seq', 'decision', 'timestamp']);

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
    ledgerHash: input.ledgerHash,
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
  const unsigned = unsignedPayload(anchor);
  return Buffer.from('{"version":' + JSON.stringify(VERSION) + ',' + canonical(unsigned).slice(1), 'utf8');
}

function validMetadata(input) {
  return input && typeof input === 'object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha || '') &&
    HASH.test(input.ledgerHash || '') &&
    Number.isSafeInteger(input.seq) && input.seq > 0 &&
    ['ok', 'hold'].includes(input.decision) &&
    typeof input.timestamp === 'string' &&
    Number.isFinite(Date.parse(input.timestamp));
}

function build(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('ledger_anchor_metadata_invalid');
  const identity = identityPayload(input);
  const payload = { anchorId: sha256(identity), ...identity };
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  const signature = crypto.sign(null, canonicalPayload({ ...payload, signature: '' }), key).toString('base64');
  return { ...payload, signature };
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
    return outcome('invalid', 'ledger_anchor_schema_invalid');
  }
  const keys = Object.keys(anchor).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof anchor.anchorId !== 'string' || !HASH.test(anchor.anchorId) ||
      !validMetadata(anchor) || typeof anchor.signature !== 'string') {
    return outcome('invalid', 'ledger_anchor_schema_invalid');
  }
  if (anchor.anchorId !== sha256(identityPayload(anchor))) {
    return outcome('invalid', 'ledger_anchor_hash_mismatch');
  }
  if (!verifySignature(anchor, options.publicKey)) {
    return outcome('invalid', 'ledger_anchor_signature_invalid');
  }
  const details = {
    anchorId: anchor.anchorId,
    commitSha: anchor.commitSha,
    ledgerHash: anchor.ledgerHash,
    seq: anchor.seq
  };
  if (anchor.decision === 'hold') return outcome('hold', 'ledger_anchor_hold', details);
  return outcome('ok', 'ledger_anchor_verified', details);
}

module.exports = { VERSION, FIELDS, canonical, sha256, canonicalPayload, build, verifySignature, verify };
