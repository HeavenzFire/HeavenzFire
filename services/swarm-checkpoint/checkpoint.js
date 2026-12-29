'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const GENESIS = '0'.repeat(64);
const MAX_ACTIVE_DOTS = 10000;
const MAX_AGE_MS = 60 * 60 * 1000;

function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new TypeError('non-JSON value');
    return encoded;
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function sha256(value) {
  return crypto.createHash('sha256').update(typeof value === 'string' ? value : canonical(value), 'utf8').digest('hex');
}

function unsignedFields(checkpoint) {
  const { ledgerHash, signature, ...fields } = checkpoint;
  return fields;
}

function validateShape(checkpoint) {
  if (!checkpoint || typeof checkpoint !== 'object' || Array.isArray(checkpoint)) throw new TypeError('checkpoint_shape');
  for (const field of ['checkpointId', 'swarmId']) {
    if (typeof checkpoint[field] !== 'string' || !checkpoint[field].trim() || checkpoint[field].length > 256) throw new TypeError(field);
  }
  if (!HASH.test(checkpoint.parentHash || '')) throw new TypeError('parent_hash');
  if (!COMMIT.test(checkpoint.commitSha || '')) throw new TypeError('commit_sha');
  if (!Number.isSafeInteger(checkpoint.activeDots) || checkpoint.activeDots < 0 || checkpoint.activeDots > MAX_ACTIVE_DOTS) throw new TypeError('active_dots');
  if (!HASH.test(checkpoint.ledgerHash || '')) throw new TypeError('ledger_hash');
  if (!Number.isSafeInteger(checkpoint.inferenceCount) || checkpoint.inferenceCount < 0) throw new TypeError('inference_count');
  if (typeof checkpoint.timestamp !== 'string') throw new TypeError('timestamp');
  const parsed = Date.parse(checkpoint.timestamp);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== checkpoint.timestamp) throw new TypeError('timestamp');
  if (typeof checkpoint.signature !== 'string' || !checkpoint.signature) throw new TypeError('signature');
}

function createCheckpoint(fields, privateKey) {
  const input = { ...fields };
  delete input.ledgerHash;
  delete input.signature;
  const ledgerHash = sha256(input);
  const key = privateKey && privateKey.type === 'private' ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  const signature = crypto.sign(null, Buffer.from(canonical({ ...input, ledgerHash })), key).toString('base64');
  const checkpoint = { ...input, ledgerHash, signature };
  validateShape(checkpoint);
  return checkpoint;
}

function verifyCheckpoint(checkpoint, publicKey, options = {}) {
  const fail = reason => ({ ok: false, reason });
  try { validateShape(checkpoint); } catch (error) { return fail(error.message); }
  const { expectedParentHash, previousInferenceCount, now = Date.now(), maxAgeMs = MAX_AGE_MS } = options;
  if (expectedParentHash !== undefined && checkpoint.parentHash !== expectedParentHash) return fail('parent_mismatch');
  if (previousInferenceCount !== undefined &&
      (!Number.isSafeInteger(previousInferenceCount) || previousInferenceCount < 0 || checkpoint.inferenceCount < previousInferenceCount)) {
    return fail('inference_count_regressed');
  }
  const timestamp = Date.parse(checkpoint.timestamp);
  const age = now - timestamp;
  if (age < 0 || age > maxAgeMs) return fail('checkpoint_stale_or_future');
  const fields = unsignedFields(checkpoint);
  if (sha256(fields) !== checkpoint.ledgerHash) return fail('ledger_hash_mismatch');
  try {
    const key = publicKey && publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    if (key.asymmetricKeyType !== 'ed25519') return fail('public_key_must_be_ed25519');
    const signed = { ...fields, ledgerHash: checkpoint.ledgerHash };
    const signature = Buffer.from(checkpoint.signature, 'base64');
    if (signature.length !== 64 || !crypto.verify(null, Buffer.from(canonical(signed)), key, signature)) return fail('signature_invalid');
  } catch { return fail('signature_invalid'); }
  return { ok: true, ledgerHash: checkpoint.ledgerHash, inferenceCount: checkpoint.inferenceCount, ageMs: age };
}

function appendWal(walPath, checkpoint) {
  const target = path.resolve(walPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const fd = fs.openSync(target, 'a', 0o600);
  try {
    fs.writeSync(fd, JSON.stringify(checkpoint) + '\n', null, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return target;
}

function readLedger(walPath) {
  if (!fs.existsSync(walPath)) return [];
  const content = fs.readFileSync(walPath, 'utf8');
  const lines = content.split(/\r?\n/).filter(line => line.trim());
  return lines.map((line, index) => {
    try { return JSON.parse(line); }
    catch { throw new Error('wal_corrupt_line:' + (index + 1)); }
  });
}

function writeCheckpoint(fields, options = {}) {
  if (!options.privateKey || !options.walPath) throw new TypeError('privateKey_and_walPath_required');
  const previous = readLedger(options.walPath).at(-1);
  const parentHash = fields.parentHash;
  if (previous && parentHash !== previous.ledgerHash) throw new Error('parent_mismatch');
  if (previous && fields.inferenceCount < previous.inferenceCount) throw new Error('inference_count_regressed');
  const checkpoint = createCheckpoint(fields, options.privateKey);
  appendWal(options.walPath, checkpoint);
  return checkpoint;
}

function readCheckpoint(walPath) {
  const ledger = readLedger(walPath);
  return ledger.length ? ledger[ledger.length - 1] : null;
}

function verifyWal(walPath, publicKey, options = {}) {
  const ledger = readLedger(walPath);
  let parentHash = options.genesisHash || GENESIS;
  let inferenceCount = 0;
  const now = options.now === undefined ? Date.now() : options.now;
  const maxAgeMs = options.maxAgeMs === undefined ? MAX_AGE_MS : options.maxAgeMs;
  for (let index = 0; index < ledger.length; index++) {
    const result = verifyCheckpoint(ledger[index], publicKey, {
      expectedParentHash: parentHash,
      previousInferenceCount: inferenceCount,
      now,
      // Historical WAL entries remain verifiable; freshness applies to the current head.
      maxAgeMs: index === ledger.length - 1 ? maxAgeMs : Number.POSITIVE_INFINITY
    });
    if (!result.ok) return { ...result, index };
    parentHash = ledger[index].ledgerHash;
    inferenceCount = ledger[index].inferenceCount;
  }
  return { ok: true, count: ledger.length, headHash: parentHash, inferenceCount };
}

module.exports = {
  GENESIS, MAX_ACTIVE_DOTS, MAX_AGE_MS, canonical, sha256,
  createCheckpoint, writeCheckpoint, readCheckpoint, verifyCheckpoint, verifyWal
};
