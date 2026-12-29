'use strict';
const crypto = require('node:crypto');
const auditTrail = require('./audit-trail.js');

const VERSION = 'ColdStorageIndex v1';
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze(['indexId', 'commitSha', 'auditHash', 'entryCount', 'firstSeq', 'lastSeq', 'merkleRoot', 'decision', 'timestamp']);

function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined || (typeof value === 'number' && !Number.isFinite(value))) throw new TypeError('non_canonical_value');
    return encoded;
  }
  if (Array.isArray(value)) {
    const parts = value.map(item => canonical(item));
    if (parts.length !== value.length) throw new TypeError('non_canonical_value');
    return '[' + parts.join(',') + ']';
  }
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}
function sha256(value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(canonical(value), 'utf8');
  return crypto.createHash('sha256').update(bytes).digest('hex');
}
function unsignedPayload(index) {
  const { signature, ...unsigned } = index;
  return { version: VERSION, ...unsigned };
}
function canonicalPayload(index) {
  return Buffer.from(canonical(unsignedPayload(index)), 'utf8');
}
function merkleRoot(entries) {
  if (!Array.isArray(entries) || entries.length === 0) throw new TypeError('entries_required');
  let level = entries.map(entry => {
    if (!entry || typeof entry.hash !== 'string' || !SHA256.test(entry.hash)) throw new TypeError('entry_hash_invalid');
    return Buffer.from(entry.hash, 'hex');
  });
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      const right = level[i + 1] || level[i];
      next.push(crypto.createHash('sha256').update(Buffer.concat([level[i], right])).digest());
    }
    level = next;
  }
  return level[0].toString('hex');
}
function sign(payload, privateKey) {
  const key = privateKey && privateKey.type === 'private' ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return crypto.sign(null, canonicalPayload(payload), key).toString('base64');
}
function validTimestamp(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) && Number.isFinite(Date.parse(value));
}
function validSchema(index) {
  if (!index || typeof index !== 'object' || Array.isArray(index)) return false;
  const keys = Object.keys(index).sort(), expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i])) return false;
  return typeof index.indexId === 'string' && !!index.indexId.trim() &&
    COMMIT.test(index.commitSha || '') && SHA256.test(index.auditHash || '') &&
    Number.isSafeInteger(index.entryCount) && index.entryCount > 0 &&
    Number.isSafeInteger(index.firstSeq) && index.firstSeq > 0 &&
    Number.isSafeInteger(index.lastSeq) && index.lastSeq >= index.firstSeq &&
    index.entryCount === index.lastSeq - index.firstSeq + 1 &&
    SHA256.test(index.merkleRoot || '') &&
    (index.decision === 'ok' || index.decision === 'hold') &&
    validTimestamp(index.timestamp) && typeof index.signature === 'string';
}
function verifySignature(index, publicKey) {
  try {
    if (!publicKey || typeof index.signature !== 'string') return false;
    const signature = Buffer.from(index.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== index.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' && crypto.verify(null, canonicalPayload(index), key, signature);
  } catch { return false; }
}
function build(input, privateKey, options = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !input.audit) throw new TypeError('cold_storage_input_invalid');
  const audit = input.audit;
  const auditResult = auditTrail.verify(audit, { publicKey: options.auditPublicKey });
  if (auditResult.exitCode === 2) throw new TypeError('audit_trail_invalid');
  const entries = audit.entries;
  if (!Array.isArray(entries) || entries.length === 0) throw new TypeError('audit_entries_missing');
  const firstSeq = entries[0].seq, lastSeq = entries[entries.length - 1].seq;
  if (entries.some((entry, i) => entry.seq !== firstSeq + i) || entries.length !== lastSeq - firstSeq + 1) {
    throw new TypeError('audit_entry_count_mismatch');
  }
  if (input.commitSha !== audit.commitSha) throw new TypeError('commit_sha_mismatch');
  const index = {
    indexId: input.indexId,
    commitSha: input.commitSha,
    auditHash: auditTrail.sha256(auditTrail.canonicalPayload(audit)),
    entryCount: entries.length,
    firstSeq,
    lastSeq,
    merkleRoot: merkleRoot(entries),
    decision: audit.decision,
    timestamp: input.timestamp
  };
  if (!validSchema({ ...index, signature: 'pending' })) throw new TypeError('cold_storage_index_invalid');
  return { ...index, signature: sign(index, privateKey) };
}
function verify(index, options = {}) {
  if (!validSchema(index)) return { ok: false, decision: 'invalid', reason: 'cold_storage_schema_invalid', exitCode: 2 };
  if (!options.audit || !Array.isArray(options.audit.entries)) return { ok: false, decision: 'invalid', reason: 'audit_missing', exitCode: 2 };
  const audit = options.audit;
  const auditResult = auditTrail.verify(audit, { publicKey: options.auditPublicKey || options.publicKey });
  if (auditResult.exitCode === 2) return { ok: false, decision: 'invalid', reason: 'audit_signature_invalid', exitCode: 2 };
  const entries = audit.entries;
  if (entries.length !== index.entryCount || index.entryCount !== index.lastSeq - index.firstSeq + 1 ||
      entries[0]?.seq !== index.firstSeq || entries[entries.length - 1]?.seq !== index.lastSeq ||
      entries.some((entry, i) => entry.seq !== index.firstSeq + i)) {
    return { ok: false, decision: 'invalid', reason: 'entry_count_mismatch', exitCode: 2 };
  }
  const auditHash = auditTrail.sha256(auditTrail.canonicalPayload(audit));
  if (auditHash !== index.auditHash || audit.commitSha !== index.commitSha) {
    return { ok: false, decision: 'invalid', reason: 'audit_binding_mismatch', exitCode: 2 };
  }
  let root;
  try { root = merkleRoot(entries); } catch {
    return { ok: false, decision: 'invalid', reason: 'merkle_root_missing', exitCode: 2 };
  }
  if (!index.merkleRoot || root !== index.merkleRoot) return { ok: false, decision: 'invalid', reason: 'merkle_root_mismatch', exitCode: 2 };
  if (!verifySignature(index, options.publicKey)) return { ok: false, decision: 'invalid', reason: 'signature_invalid', exitCode: 2 };
  if (index.decision !== audit.decision) return { ok: false, decision: 'invalid', reason: 'decision_mismatch', exitCode: 2 };
  if (index.decision === 'hold' || auditResult.exitCode === 1) {
    return { ok: false, decision: 'hold', reason: 'cold_storage_hold', exitCode: 1, indexId: index.indexId };
  }
  return { ok: true, decision: 'ok', reason: 'cold_storage_index_verified', exitCode: 0,
    indexId: index.indexId, commitSha: index.commitSha, entryCount: index.entryCount,
    firstSeq: index.firstSeq, lastSeq: index.lastSeq, merkleRoot: index.merkleRoot,
    auditHash: index.auditHash, indexHash: sha256(canonicalPayload(index)) };
}
module.exports = { VERSION, FIELDS, canonical, sha256, canonicalPayload, merkleRoot, build, verify, verifySignature };
