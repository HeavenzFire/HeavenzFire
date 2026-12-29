'use strict';

const crypto = require('node:crypto');

const COMMIT = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;
const KEYS = [
  'blockers', 'checkpointHash', 'commitSha', 'handoffId',
  'nextActions', 'openPrs', 'promotionHash', 'signature',
  'timestamp', 'version'
].sort();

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

function identityPayload(manifest) {
  const { handoffId, signature, ...payload } = manifest;
  return payload;
}

function unsignedPayload(manifest) {
  const { signature, ...payload } = manifest;
  return payload;
}

function signPayload(payload, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new TypeError('private_key_must_be_ed25519');
  }
  return crypto.sign(null, Buffer.from(canonical(payload)), key).toString('base64');
}

function validateShape(manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) ||
      canonical(Object.keys(manifest).sort()) !== canonical(KEYS) ||
      manifest.version !== 1 ||
      !COMMIT.test(manifest.commitSha || '') ||
      typeof manifest.promotionHash !== 'string' ||
      typeof manifest.checkpointHash !== 'string' ||
      !Array.isArray(manifest.openPrs) ||
      !manifest.openPrs.every(n => Number.isSafeInteger(n) && n > 0) ||
      !Array.isArray(manifest.nextActions) ||
      !manifest.nextActions.every(s => typeof s === 'string') ||
      !Array.isArray(manifest.blockers) ||
      !manifest.blockers.every(s => typeof s === 'string') ||
      typeof manifest.timestamp !== 'string' ||
      !Number.isFinite(Date.parse(manifest.timestamp)) ||
      new Date(manifest.timestamp).toISOString() !== manifest.timestamp ||
      typeof manifest.handoffId !== 'string' || !HASH.test(manifest.handoffId) ||
      typeof manifest.signature !== 'string' || !manifest.signature) {
    throw new TypeError('handoff_manifest_metadata_invalid');
  }
  if ((manifest.promotionHash && !HASH.test(manifest.promotionHash)) ||
      (manifest.checkpointHash && !HASH.test(manifest.checkpointHash))) {
    throw new TypeError('handoff_manifest_hash_invalid');
  }
}

function build(input, privateKey) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('handoff_manifest_input_invalid');
  }
  const payload = {
    version: 1,
    commitSha: input.commitSha,
    promotionHash: input.promotionHash || '',
    checkpointHash: input.checkpointHash || '',
    openPrs: input.openPrs === undefined ? [] : input.openPrs,
    nextActions: input.nextActions === undefined ? [] : input.nextActions,
    blockers: input.blockers === undefined ? [] : input.blockers,
    timestamp: input.timestamp
  };
  validateShape({ ...payload, handoffId: '0'.repeat(64), signature: 'pending' });
  const manifest = { ...payload, handoffId: sha256(payload) };
  return { ...manifest, signature: signPayload(manifest, privateKey) };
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

function verify(manifest, publicKey, options = {}) {
  try {
    validateShape(manifest);
    if (manifest.handoffId !== sha256(identityPayload(manifest))) {
      return result('invalid', 'handoff_id_mismatch');
    }
    if (options.expectedCommitSha &&
        (!COMMIT.test(options.expectedCommitSha) || manifest.commitSha !== options.expectedCommitSha)) {
      return result('invalid', 'commit_mismatch');
    }
    const signature = Buffer.from(manifest.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== manifest.signature) {
      return result('invalid', 'signature_invalid');
    }
    const key = publicKey && publicKey.type === 'public'
      ? publicKey : crypto.createPublicKey(publicKey);
    if (key.asymmetricKeyType !== 'ed25519' ||
        !crypto.verify(null, Buffer.from(canonical(unsignedPayload(manifest))), key, signature)) {
      return result('invalid', 'signature_invalid');
    }
    if (!HASH.test(manifest.promotionHash) ||
        !HASH.test(manifest.checkpointHash) ||
        manifest.nextActions.length === 0 ||
        manifest.nextActions.some(action => !action.trim())) {
      return result('hold', 'handoff_evidence_or_next_actions_missing', {
        handoffId: manifest.handoffId, commitSha: manifest.commitSha
      });
    }
    return result('ok', 'signed_handoff_verified', {
      handoffId: manifest.handoffId,
      commitSha: manifest.commitSha,
      promotionHash: manifest.promotionHash,
      checkpointHash: manifest.checkpointHash,
      openPrs: manifest.openPrs,
      nextActions: manifest.nextActions,
      blockers: manifest.blockers
    });
  } catch (error) {
    return result('invalid', error.message || 'handoff_manifest_invalid');
  }
}

module.exports = {
  canonical, sha256, build, verify, identityPayload, unsignedPayload, validateShape
};
