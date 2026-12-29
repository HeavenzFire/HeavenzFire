'use strict';

const crypto = require('node:crypto');

const VERSION = 'ReleaseIndex v1';
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze([
  'indexId', 'commitSha', 'tombstoneHash', 'certificateHash',
  'modules', 'decision', 'timestamp'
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

function unsignedPayload(index) {
  const { signature, ...unsigned } = index;
  return unsigned;
}

function identityPayload(input, modules) {
  return {
    commitSha: input.commitSha,
    tombstoneHash: input.tombstoneHash,
    certificateHash: input.certificateHash,
    modules,
    decision: input.decision,
    timestamp: input.timestamp
  };
}

function validateModules(modules) {
  if (!Array.isArray(modules)) throw new TypeError('modules_must_be_array');
  const seenNames = new Set();
  const seenHashes = new Set();
  const normalized = modules.map(module => {
    if (!module || typeof module !== 'object' || Array.isArray(module) ||
        Object.keys(module).sort().join(',') !== 'hash,name' ||
        typeof module.name !== 'string' || !module.name.trim() ||
        module.name !== module.name.trim() ||
        !SHA256.test(module.hash || '')) {
      throw new TypeError('invalid_module_entry');
    }
    if (seenNames.has(module.name)) throw new TypeError('duplicate_module_name');
    if (seenHashes.has(module.hash)) throw new TypeError('duplicate_module_hash');
    seenNames.add(module.name);
    seenHashes.add(module.hash);
    return { name: module.name, hash: module.hash };
  }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return normalized;
}

function signPayload(payload, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return crypto.sign(null, Buffer.from(canonical({ version: VERSION, ...payload }), 'utf8'), key).toString('base64');
}

function verifySignature(index, publicKey) {
  try {
    if (!index || typeof index.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(index.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== index.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, Buffer.from(canonical({ version: VERSION, ...unsignedPayload(index) }), 'utf8'), key, signature);
  } catch {
    return false;
  }
}

function build(input, privateKey) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      !COMMIT.test(input.commitSha || '') ||
      !SHA256.test(input.tombstoneHash || '') ||
      !SHA256.test(input.certificateHash || '') ||
      !['ok', 'hold'].includes(input.decision) ||
      typeof input.timestamp !== 'string' || !Number.isFinite(Date.parse(input.timestamp))) {
    throw new TypeError('release_index_metadata_invalid');
  }
  const modules = validateModules(input.modules);
  const identity = identityPayload(input, modules);
  const payload = { indexId: sha256(identity), ...identity };
  return { ...payload, signature: signPayload(payload, privateKey) };
}

function result(decision, reason, extra = {}) {
  return {
    ok: decision === 'ok',
    decision,
    reason,
    exitCode: decision === 'ok' ? 0 : decision === 'hold' ? 1 : 2,
    ...extra
  };
}

function verify(index, publicKey) {
  if (!index || typeof index !== 'object' || Array.isArray(index)) {
    return result('invalid', 'release_index_schema_invalid');
  }
  const keys = Object.keys(index).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof index.indexId !== 'string' || !SHA256.test(index.indexId) ||
      !COMMIT.test(index.commitSha || '') ||
      !SHA256.test(index.tombstoneHash || '') ||
      !SHA256.test(index.certificateHash || '') ||
      !['ok', 'hold'].includes(index.decision) ||
      typeof index.timestamp !== 'string' || !Number.isFinite(Date.parse(index.timestamp)) ||
      typeof index.signature !== 'string') {
    return result('invalid', 'release_index_schema_invalid');
  }

  let modules;
  try {
    modules = validateModules(index.modules);
  } catch (error) {
    return result('invalid', error.message);
  }
  if (canonical(modules) !== canonical(index.modules)) {
    return result('invalid', 'modules_not_canonical');
  }
  if (index.indexId !== sha256(identityPayload(index, modules))) {
    return result('invalid', 'index_hash_mismatch');
  }
  if (!verifySignature(index, publicKey)) {
    return result('invalid', 'signature_invalid');
  }
  if (index.decision === 'hold') {
    return result('hold', 'release_index_hold', {
      indexId: index.indexId, commitSha: index.commitSha, moduleCount: modules.length
    });
  }
  return result('ok', 'release_index_verified', {
    indexId: index.indexId, commitSha: index.commitSha, moduleCount: modules.length
  });
}

module.exports = {
  VERSION, FIELDS, canonical, sha256, build, verify, verifySignature, validateModules
};
