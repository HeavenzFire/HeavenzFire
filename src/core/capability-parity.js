'use strict';

const crypto = require('node:crypto');

const VERSION = 'ParityRegistry v1';
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const MIN_PARITY = 0.90;
const FIELDS = Object.freeze([
  'registryId', 'commitSha', 'proofHash', 'capabilities',
  'parityScore', 'decision', 'timestamp'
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

function identityPayload(input, capabilities) {
  return {
    commitSha: input.commitSha,
    proofHash: input.proofHash,
    capabilities,
    parityScore: input.parityScore,
    decision: input.decision,
    timestamp: input.timestamp
  };
}

function validateCapabilities(capabilities) {
  if (!Array.isArray(capabilities)) throw new TypeError('capabilities_must_be_array');
  const seen = new Set();
  return capabilities.map(capability => {
    if (!capability || typeof capability !== 'object' || Array.isArray(capability) ||
        Object.keys(capability).sort().join(',') !== 'name,status' ||
        typeof capability.name !== 'string' || !capability.name.trim() ||
        capability.name !== capability.name.trim() ||
        typeof capability.status !== 'string' || !capability.status.trim() ||
        capability.status !== capability.status.trim()) {
      throw new TypeError('invalid_capability_entry');
    }
    if (seen.has(capability.name)) throw new TypeError('duplicate_capability_name');
    seen.add(capability.name);
    return { name: capability.name, status: capability.status };
  }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}

function signPayload(payload, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return crypto.sign(null, Buffer.from(canonical({ version: VERSION, ...payload }), 'utf8'), key).toString('base64');
}

function verifySignature(registry, publicKey) {
  try {
    if (!registry || typeof registry.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(registry.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== registry.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    const { signature: ignored, ...unsigned } = registry;
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, Buffer.from(canonical({ version: VERSION, ...unsigned }), 'utf8'), key, signature);
  } catch {
    return false;
  }
}

function validMetadata(input) {
  return input && typeof input === 'object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha || '') &&
    SHA256.test(input.proofHash || '') &&
    typeof input.parityScore === 'number' && Number.isFinite(input.parityScore) &&
    input.parityScore >= 0 && input.parityScore <= 1 &&
    ['ok', 'hold'].includes(input.decision) &&
    (input.parityScore >= MIN_PARITY || input.decision === 'hold') &&
    typeof input.timestamp === 'string' && Number.isFinite(Date.parse(input.timestamp));
}

function build(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('parity_registry_metadata_invalid');
  const capabilities = validateCapabilities(input.capabilities);
  const identity = identityPayload(input, capabilities);
  const payload = { registryId: sha256(identity), ...identity };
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

function verify(registry, publicKey) {
  if (!registry || typeof registry !== 'object' || Array.isArray(registry)) {
    return result('invalid', 'parity_registry_schema_invalid');
  }
  const keys = Object.keys(registry).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof registry.registryId !== 'string' || !SHA256.test(registry.registryId) ||
      !validMetadata(registry) || typeof registry.signature !== 'string') {
    return result('invalid', 'parity_registry_schema_invalid');
  }

  let capabilities;
  try {
    capabilities = validateCapabilities(registry.capabilities);
  } catch (error) {
    return result('invalid', error.message);
  }
  if (canonical(capabilities) !== canonical(registry.capabilities)) {
    return result('invalid', 'capabilities_not_canonical');
  }
  if (registry.registryId !== sha256(identityPayload(registry, capabilities))) {
    return result('invalid', 'registry_hash_mismatch');
  }
  if (!verifySignature(registry, publicKey)) {
    return result('invalid', 'signature_invalid');
  }
  if (registry.parityScore < MIN_PARITY || registry.decision === 'hold') {
    return result('hold', registry.parityScore < MIN_PARITY ? 'parity_below_threshold' : 'parity_registry_hold', {
      registryId: registry.registryId, commitSha: registry.commitSha,
      parityScore: registry.parityScore, capabilityCount: capabilities.length
    });
  }
  return result('ok', 'parity_registry_verified', {
    registryId: registry.registryId, commitSha: registry.commitSha,
    parityScore: registry.parityScore, capabilityCount: capabilities.length
  });
}

module.exports = {
  VERSION, FIELDS, MIN_PARITY, canonical, sha256, build, verify,
  verifySignature, validateCapabilities
};
