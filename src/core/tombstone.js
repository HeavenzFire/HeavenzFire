'use strict';
const crypto = require('node:crypto');

const VERSION = 'TombstoneRecord v1';
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze([
  'tombstoneId', 'commitSha', 'recallHash', 'entrySeq', 'retentionDays',
  'ageDays', 'decision', 'timestamp'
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
  const keys = Object.keys(value).sort();
  return '{' + keys.map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function canonicalPayload(record) {
  const { signature, ...unsigned } = record;
  return Buffer.from('{"version":' + JSON.stringify(VERSION) + ',' + canonical(unsigned).slice(1), 'utf8');
}

function sha256(value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(canonical(value), 'utf8');
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function validTimestamp(value) {
  return typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function validSchema(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  const keys = Object.keys(record).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i])) return false;
  return typeof record.tombstoneId === 'string' && !!record.tombstoneId.trim() &&
    COMMIT.test(record.commitSha || '') &&
    SHA256.test(record.recallHash || '') &&
    Number.isSafeInteger(record.entrySeq) && record.entrySeq > 0 &&
    Number.isSafeInteger(record.retentionDays) && record.retentionDays > 0 &&
    typeof record.ageDays === 'number' && Number.isFinite(record.ageDays) && record.ageDays >= 0 &&
    (record.decision === 'purge' || record.decision === 'retain') &&
    validTimestamp(record.timestamp) &&
    typeof record.signature === 'string';
}

function sign(record, privateKey) {
  const key = privateKey && privateKey.type === 'private' ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return crypto.sign(null, canonicalPayload(record), key).toString('base64');
}

function verifySignature(record, publicKey) {
  try {
    if (!publicKey || typeof record.signature !== 'string') return false;
    const signature = Buffer.from(record.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== record.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, canonicalPayload(record), key, signature);
  } catch {
    return false;
  }
}

function evaluate(record, options = {}) {
  if (!validSchema(record)) {
    return { ok: false, decision: 'invalid', reason: 'tombstone_schema_invalid', exitCode: 2 };
  }
  if (!verifySignature(record, options.publicKey)) {
    return { ok: false, decision: 'invalid', reason: 'signature_invalid', exitCode: 2 };
  }
  const expectedDecision = record.ageDays >= record.retentionDays ? 'purge' : 'retain';
  if (record.decision !== expectedDecision) {
    return { ok: false, decision: 'invalid', reason: 'retention_decision_mismatch', exitCode: 2 };
  }
  return {
    ok: true,
    decision: expectedDecision,
    reason: expectedDecision === 'purge' ? 'retention_period_elapsed' : 'retention_period_active',
    exitCode: expectedDecision === 'purge' ? 0 : 1,
    tombstoneId: record.tombstoneId,
    commitSha: record.commitSha,
    entrySeq: record.entrySeq,
    retentionDays: record.retentionDays,
    ageDays: record.ageDays
  };
}

module.exports = {
  VERSION, FIELDS, canonical, canonicalPayload, sha256,
  sign, verifySignature, validSchema, evaluate
};
