'use strict';

const crypto = require('node:crypto');

const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const MIN_READINESS_SCORE = 0.90;

function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined || (typeof value === 'number' && !Number.isFinite(value))) {
      throw new TypeError('non_canonical_value');
    }
    return encoded;
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function sha256(value) {
  return crypto.createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}

function unsignedPayload(pack) {
  const { signature, ...unsigned } = pack;
  return unsigned;
}

function validateFiles(files) {
  if (!Array.isArray(files)) throw new TypeError('files_must_be_array');
  const seen = new Set();
  let totalSize = 0;
  const normalized = files.map(file => {
    if (!file || typeof file !== 'object' || Array.isArray(file) ||
        typeof file.path !== 'string' || !file.path.trim() ||
        file.path.includes('\\') || file.path.startsWith('/') ||
        file.path.split('/').some(part => !part || part === '.' || part === '..') ||
        !SHA256.test(file.sha256 || '') ||
        !Number.isSafeInteger(file.size) || file.size < 0) {
      throw new TypeError('invalid_file_entry');
    }
    if (seen.has(file.path)) throw new TypeError('duplicate_file_path');
    seen.add(file.path);
    totalSize += file.size;
    if (!Number.isSafeInteger(totalSize)) throw new TypeError('total_size_overflow');
    return { path: file.path, sha256: file.sha256, size: file.size };
  }).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return { files: normalized, totalSize };
}

function signPayload(payload, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return crypto.sign(null, Buffer.from(canonical(payload)), key).toString('base64');
}

function verifySignature(pack, publicKey) {
  try {
    if (!pack || typeof pack.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(pack.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== pack.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, Buffer.from(canonical(unsignedPayload(pack))), key, signature);
  } catch {
    return false;
  }
}

function build(input, privateKey) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('release_pack_input_invalid');
  }
  if (!COMMIT.test(input.commitSha || '') ||
      !SHA256.test(input.cutoverHash || '') ||
      !Number.isFinite(input.readinessScore) ||
      input.readinessScore < 0 || input.readinessScore > 1 ||
      typeof input.timestamp !== 'string' || !Number.isFinite(Date.parse(input.timestamp))) {
    throw new TypeError('release_pack_metadata_invalid');
  }
  const { files, totalSize } = validateFiles(input.files);
  if (input.totalSize !== undefined && input.totalSize !== totalSize) {
    throw new TypeError('total_size_mismatch');
  }
  const payload = {
    version: 1,
    packId: sha256({
      commitSha: input.commitSha,
      cutoverHash: input.cutoverHash,
      files,
      totalSize,
      readinessScore: input.readinessScore,
      timestamp: input.timestamp
    }),
    commitSha: input.commitSha,
    cutoverHash: input.cutoverHash,
    files,
    totalSize,
    readinessScore: input.readinessScore,
    timestamp: input.timestamp
  };
  return { ...payload, signature: signPayload(payload, privateKey) };
}

function verify(pack, publicKey) {
  if (!pack || typeof pack !== 'object' || Array.isArray(pack) ||
      pack.version !== 1 || typeof pack.packId !== 'string' ||
      !COMMIT.test(pack.commitSha || '') || !SHA256.test(pack.cutoverHash || '') ||
      !Number.isFinite(pack.readinessScore) || pack.readinessScore < 0 ||
      pack.readinessScore > 1 || typeof pack.timestamp !== 'string' ||
      !Number.isFinite(Date.parse(pack.timestamp)) || typeof pack.signature !== 'string') {
    return { ok: false, decision: 'invalid', reason: 'release_pack_metadata_invalid', exitCode: 2 };
  }
  let checked;
  try {
    checked = validateFiles(pack.files);
  } catch (error) {
    return { ok: false, decision: 'invalid', reason: error.message, exitCode: 2 };
  }
  if (checked.totalSize !== pack.totalSize) {
    return { ok: false, decision: 'invalid', reason: 'total_size_mismatch', exitCode: 2 };
  }
  const expectedId = sha256({
    commitSha: pack.commitSha,
    cutoverHash: pack.cutoverHash,
    files: checked.files,
    totalSize: checked.totalSize,
    readinessScore: pack.readinessScore,
    timestamp: pack.timestamp
  });
  if (pack.packId !== expectedId || canonical(checked.files) !== canonical(pack.files)) {
    return { ok: false, decision: 'invalid', reason: 'canonical_pack_mismatch', exitCode: 2 };
  }
  if (!verifySignature(pack, publicKey)) {
    return { ok: false, decision: 'invalid', reason: 'signature_invalid', exitCode: 2 };
  }
  if (pack.readinessScore < MIN_READINESS_SCORE) {
    return { ok: false, decision: 'hold', reason: 'readiness_score_below_minimum', exitCode: 1 };
  }
  return {
    ok: true,
    decision: 'ready',
    reason: 'release_pack_verified',
    exitCode: 0,
    packId: pack.packId,
    commitSha: pack.commitSha,
    totalSize: pack.totalSize,
    fileCount: pack.files.length
  };
}

module.exports = { canonical, sha256, build, verify, verifySignature, validateFiles, MIN_READINESS_SCORE };
