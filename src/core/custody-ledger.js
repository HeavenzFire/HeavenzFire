'use strict';

const crypto = require('node:crypto');
const VERSION = 'CustodyLedger v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze(['ledgerId', 'commitSha', 'sealHash', 'custodyHash', 'seq', 'decision', 'timestamp']);

function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined || (typeof value === 'number' && !Number.isFinite(value))) throw new TypeError('non_canonical_value');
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
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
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

function custodyPayload(input) {
  return { ...identityPayload(input), custodyHash: input.custodyHash };
}

function unsignedPayload(ledger) {
  const { signature, ...unsigned } = ledger;
  return unsigned;
}

function canonicalPayload(ledger) {
  return Buffer.from(canonical({ version: VERSION, ...unsignedPayload(ledger) }), 'utf8');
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
  if (!validMetadata(input)) throw new TypeError('custody_ledger_metadata_invalid');
  if (!privateKey) throw new TypeError('private_key_required');
  const identity = identityPayload(input);
  const custodyHash = sha256(identity);
  const ledgerId = sha256({ ...identity, custodyHash });
  const payload = { ledgerId, ...identity, custodyHash };
  const key = privateKey.type === 'private' ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return { ...payload, signature: crypto.sign(null, canonicalPayload(payload), key).toString('base64') };
}

function verifySignature(ledger, publicKey) {
  try {
    if (!ledger || typeof ledger.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(ledger.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== ledger.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' && crypto.verify(null, canonicalPayload(ledger), key, signature);
  } catch {
    return false;
  }
}

function outcome(decision, reason, extra = {}) {
  return { ok: decision === 'ok', decision, reason, exitCode: decision === 'ok' ? 0 : decision === 'hold' ? 1 : 2, ...extra };
}

function verify(ledger, options = {}) {
  if (!ledger || typeof ledger !== 'object' || Array.isArray(ledger)) return outcome('invalid', 'custody_ledger_schema_invalid');
  const keys = Object.keys(ledger).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof ledger.ledgerId !== 'string' || !HASH.test(ledger.ledgerId) ||
      typeof ledger.custodyHash !== 'string' || !HASH.test(ledger.custodyHash) ||
      !validMetadata(ledger) || typeof ledger.signature !== 'string') {
    return outcome('invalid', 'custody_ledger_schema_invalid');
  }
  const identity = identityPayload(ledger);
  if (ledger.custodyHash !== sha256(identity)) return outcome('invalid', 'custody_ledger_hash_mismatch');
  if (ledger.ledgerId !== sha256({ ...identity, custodyHash: ledger.custodyHash })) return outcome('invalid', 'custody_ledger_id_mismatch');
  if (!verifySignature(ledger, options.publicKey)) return outcome('invalid', 'custody_ledger_signature_invalid');
  const details = { ledgerId: ledger.ledgerId, commitSha: ledger.commitSha, sealHash: ledger.sealHash, custodyHash: ledger.custodyHash, seq: ledger.seq };
  if (ledger.decision === 'hold') return outcome('hold', 'custody_ledger_hold', details);
  return outcome('ok', 'custody_ledger_verified', details);
}

module.exports = { VERSION, FIELDS, canonical, sha256, canonicalPayload, build, verifySignature, verify };
