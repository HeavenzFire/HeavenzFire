'use strict';
const crypto = require('node:crypto');
const VERSION = 'AuditTrail v1';
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const DECISIONS = new Set(['ok', 'hold']);
const FIELDS = Object.freeze(['auditId', 'commitSha', 'certificateHash', 'entries', 'decision', 'timestamp']);

function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined || (typeof value === 'number' && !Number.isFinite(value))) throw new TypeError('non_canonical_value');
    return encoded;
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}
function sha256(value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(canonical(value), 'utf8');
  return crypto.createHash('sha256').update(bytes).digest('hex');
}
function unsignedPayload(audit) {
  const { signature, ...unsigned } = audit;
  return { version: VERSION, ...unsigned };
}
function canonicalPayload(audit) {
  const { version, ...payload } = unsignedPayload(audit);
  return Buffer.from('{"version":' + JSON.stringify(version) + ',' + canonical(payload).slice(1), 'utf8');
}
function entryHash(seq, event, previousHash) {
  return sha256({ seq, event, previousHash });
}
function sign(payload, privateKey) {
  const key = privateKey && privateKey.type === 'private' ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return crypto.sign(null, canonicalPayload(payload), key).toString('base64');
}
function build(input, privateKey) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('audit_input_invalid');
  const entries = Array.isArray(input.entries) ? input.entries.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || !Object.hasOwn(entry, 'event')) throw new TypeError('audit_event_invalid');
    const seq = index + 1;
    const previousHash = index === 0 ? null : undefined;
    return { seq, event: entry.event, hash: entryHash(seq, entry.event, previousHash) };
  }) : [];
  // The chain uses the prior computed digest, making every later record commit to its history.
  let previousHash = null;
  for (let i = 0; i < entries.length; i++) {
    entries[i].hash = entryHash(entries[i].seq, entries[i].event, previousHash);
    previousHash = entries[i].hash;
  }
  const audit = {
    auditId: input.auditId,
    commitSha: input.commitSha,
    certificateHash: input.certificateHash,
    entries,
    decision: input.decision,
    timestamp: input.timestamp
  };
  return { ...audit, signature: sign(audit, privateKey) };
}
function validTimestamp(value) {
  return typeof value === 'string' &&
    /^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
}
function validSchema(audit) {
  if (!audit || typeof audit !== 'object' || Array.isArray(audit)) return false;
  const keys = Object.keys(audit).sort(), expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i])) return false;
  if (typeof audit.auditId !== 'string' || !audit.auditId.trim() ||
      !COMMIT.test(audit.commitSha || '') || !SHA256.test(audit.certificateHash || '') ||
      !Array.isArray(audit.entries) || audit.entries.length === 0 ||
      !DECISIONS.has(audit.decision) || !validTimestamp(audit.timestamp) ||
      typeof audit.signature !== 'string') return false;
  return audit.entries.every(entry => entry && typeof entry === 'object' && !Array.isArray(entry) &&
    Object.keys(entry).sort().join(',') === 'event,hash,seq' &&
    Number.isSafeInteger(entry.seq) && entry.seq > 0 &&
    typeof entry.hash === 'string' && SHA256.test(entry.hash));
}
function verifySignature(audit, publicKey) {
  try {
    if (typeof audit.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(audit.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== audit.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' && crypto.verify(null, canonicalPayload(audit), key, signature);
  } catch { return false; }
}
function verify(audit, options = {}) {
  if (!validSchema(audit)) return { ok: false, decision: 'invalid', reason: 'audit_schema_invalid', exitCode: 2 };
  let previousHash = null;
  for (let index = 0; index < audit.entries.length; index++) {
    const entry = audit.entries[index];
    if (entry.seq !== index + 1) return { ok: false, decision: 'invalid', reason: 'entry_sequence_invalid', exitCode: 2, index };
    if (entry.hash !== entryHash(entry.seq, entry.event, previousHash)) {
      return { ok: false, decision: 'invalid', reason: 'entry_hash_invalid', exitCode: 2, index };
    }
    previousHash = entry.hash;
  }
  if (!verifySignature(audit, options.publicKey)) return { ok: false, decision: 'invalid', reason: 'signature_invalid', exitCode: 2 };
  if (audit.decision === 'hold') return { ok: false, decision: 'hold', reason: 'audit_requests_hold', exitCode: 1, auditId: audit.auditId };
  return { ok: true, decision: 'ok', reason: 'signed_audit_trail_verified', exitCode: 0, auditId: audit.auditId, commitSha: audit.commitSha, entryCount: audit.entries.length, auditHash: sha256(canonicalPayload(audit)) };
}
module.exports = { VERSION, FIELDS, canonical, canonicalPayload, sha256, entryHash, build, verify, verifySignature };
