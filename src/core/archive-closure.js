'use strict';

const crypto = require('node:crypto');

const VERSION = 'ArchiveClosure v1';
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze([
  'closureId', 'commitSha', 'parityHash', 'proofHash',
  'openBlockers', 'decision', 'timestamp'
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

function identityPayload(input) {
  return {
    commitSha: input.commitSha,
    parityHash: input.parityHash,
    proofHash: input.proofHash,
    openBlockers: input.openBlockers,
    decision: input.decision,
    timestamp: input.timestamp
  };
}

function unsignedPayload(closure) {
  const { signature, ...unsigned } = closure;
  return unsigned;
}

function signPayload(payload, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return crypto.sign(null, Buffer.from(canonical({ version: VERSION, ...payload }), 'utf8'), key).toString('base64');
}

function verifySignature(closure, publicKey) {
  try {
    if (!closure || typeof closure.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(closure.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== closure.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, Buffer.from(canonical({ version: VERSION, ...unsignedPayload(closure) }), 'utf8'), key, signature);
  } catch {
    return false;
  }
}

function validMetadata(input) {
  return input && typeof input === 'object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha || '') &&
    SHA256.test(input.parityHash || '') &&
    SHA256.test(input.proofHash || '') &&
    Number.isSafeInteger(input.openBlockers) && input.openBlockers >= 0 &&
    ['close', 'hold'].includes(input.decision) &&
    (input.openBlockers === 0 || input.decision === 'hold') &&
    typeof input.timestamp === 'string' &&
    Number.isFinite(Date.parse(input.timestamp));
}

function build(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('archive_closure_metadata_invalid');
  const identity = identityPayload(input);
  const payload = { closureId: sha256(identity), ...identity };
  return { ...payload, signature: signPayload(payload, privateKey) };
}

function result(decision, reason, extra = {}) {
  return {
    ok: decision === 'close',
    decision,
    reason,
    exitCode: decision === 'close' ? 0 : decision === 'hold' ? 1 : 2,
    ...extra
  };
}

function verify(closure, publicKey) {
  if (!closure || typeof closure !== 'object' || Array.isArray(closure)) {
    return result('invalid', 'archive_closure_schema_invalid');
  }
  const keys = Object.keys(closure).sort();
  const expected = [...FIELDS, 'signature'].sort();
  if (keys.length !== expected.length || !keys.every((key, i) => key === expected[i]) ||
      typeof closure.closureId !== 'string' || !SHA256.test(closure.closureId) ||
      !validMetadata(closure) || typeof closure.signature !== 'string') {
    return result('invalid', 'archive_closure_schema_invalid');
  }
  if (closure.closureId !== sha256(identityPayload(closure))) {
    return result('invalid', 'closure_hash_mismatch');
  }
  if (!verifySignature(closure, publicKey)) {
    return result('invalid', 'signature_invalid');
  }
  if (closure.openBlockers > 0 || closure.decision === 'hold') {
    return result('hold', closure.openBlockers > 0 ? 'open_blockers_remaining' : 'archive_closure_hold', {
      closureId: closure.closureId,
      commitSha: closure.commitSha,
      openBlockers: closure.openBlockers
    });
  }
  return result('close', 'archive_closure_verified', {
    closureId: closure.closureId,
    commitSha: closure.commitSha,
    openBlockers: 0
  });
}

module.exports = {
  VERSION, FIELDS, canonical, sha256, build, verify, verifySignature
};
