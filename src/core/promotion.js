'use strict';

const crypto = require('node:crypto');

const COMMIT = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;
const REQUIRED_KEYS = [
  'action', 'attestationHash', 'commitSha', 'decision', 'planId',
  'previousCommitSha', 'releasePackHash', 'signature', 'timestamp', 'version'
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

function identityPayload(plan) {
  const { planId, signature, ...payload } = plan;
  return payload;
}

function unsignedPayload(plan) {
  const { signature, ...payload } = plan;
  return payload;
}

function signPayload(payload, privateKey) {
  const key = privateKey && privateKey.type === 'private'
    ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return crypto.sign(null, Buffer.from(canonical(payload)), key).toString('base64');
}

function create(input, privateKey) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('promotion_plan_input_invalid');
  }
  const payload = {
    version: 1,
    commitSha: input.commitSha,
    releasePackHash: input.releasePackHash || '',
    attestationHash: input.attestationHash || '',
    previousCommitSha: input.previousCommitSha || '',
    action: input.action,
    decision: input.action,
    timestamp: input.timestamp
  };
  validateShape({ ...payload, planId: '0'.repeat(64), signature: 'pending' });
  const plan = { ...payload, planId: sha256(payload) };
  return { ...plan, signature: signPayload(plan, privateKey) };
}

function result(decision, reason, extra = {}) {
  return {
    ok: decision === 'promote' || decision === 'rollback',
    decision,
    reason,
    exitCode: decision === 'promote' || decision === 'rollback' ? 0 : decision === 'hold' ? 1 : 2,
    ...extra
  };
}

function validateShape(plan) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan) ||
      canonical(Object.keys(plan).sort()) !== canonical(REQUIRED_KEYS) ||
      plan.version !== 1 ||
      !COMMIT.test(plan.commitSha || '') ||
      typeof plan.releasePackHash !== 'string' ||
      typeof plan.attestationHash !== 'string' ||
      typeof plan.previousCommitSha !== 'string' ||
      !['promote', 'rollback'].includes(plan.action) ||
      plan.decision !== plan.action ||
      typeof plan.timestamp !== 'string' ||
      !Number.isFinite(Date.parse(plan.timestamp)) ||
      new Date(plan.timestamp).toISOString() !== plan.timestamp ||
      typeof plan.planId !== 'string' || !HASH.test(plan.planId) ||
      typeof plan.signature !== 'string' || !plan.signature) {
    throw new TypeError('promotion_plan_metadata_invalid');
  }
  if ((plan.releasePackHash && !HASH.test(plan.releasePackHash)) ||
      (plan.attestationHash && !HASH.test(plan.attestationHash)) ||
      (plan.previousCommitSha && !COMMIT.test(plan.previousCommitSha))) {
    throw new TypeError('promotion_plan_hash_invalid');
  }
}

function verifySignature(plan, publicKey) {
  try {
    if (!publicKey || typeof plan.signature !== 'string') return false;
    const signature = Buffer.from(plan.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== plan.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' &&
      crypto.verify(null, Buffer.from(canonical(unsignedPayload(plan))), key, signature);
  } catch {
    return false;
  }
}

function evaluate(plan, options = {}) {
  try {
    validateShape(plan);
    if (plan.planId !== sha256(identityPayload(plan))) {
      return result('invalid', 'plan_id_mismatch');
    }
    if (!verifySignature(plan, options.publicKey)) {
      return result('invalid', 'signature_invalid');
    }
    if (options.expectedCommitSha &&
        (!COMMIT.test(options.expectedCommitSha) || plan.commitSha !== options.expectedCommitSha)) {
      return result('invalid', 'commit_mismatch');
    }

    if (plan.action === 'rollback') {
      if (!COMMIT.test(plan.previousCommitSha || '')) {
        return result('invalid', 'rollback_target_missing_or_invalid');
      }
      return result('rollback', 'signed_rollback_target_verified', {
        planId: plan.planId, commitSha: plan.commitSha,
        rollbackTo: plan.previousCommitSha
      });
    }

    if (!HASH.test(plan.releasePackHash || '') ||
        !HASH.test(plan.attestationHash || '') ||
        !COMMIT.test(plan.previousCommitSha || '') ||
        plan.previousCommitSha === plan.commitSha) {
      return result('hold', 'promotion_evidence_or_previous_commit_invalid', {
        planId: plan.planId, commitSha: plan.commitSha
      });
    }
    return result('promote', 'signed_promotion_evidence_verified', {
      planId: plan.planId, commitSha: plan.commitSha,
      releasePackHash: plan.releasePackHash,
      attestationHash: plan.attestationHash,
      previousCommitSha: plan.previousCommitSha
    });
  } catch (error) {
    return result('invalid', error.message || 'promotion_plan_invalid');
  }
}

module.exports = {
  canonical, sha256, create, evaluate, verifySignature,
  identityPayload, unsignedPayload, validateShape
};
