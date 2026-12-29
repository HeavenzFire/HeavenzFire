'use strict';

const crypto = require('node:crypto');

const COMMIT = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;
const FIELDS = [
  'activeDots', 'checkpointHash', 'commitSha', 'decision', 'drainedDots',
  'epilogueId', 'handoffHash', 'pendingTasks', 'signature', 'timestamp'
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

function identityPayload(record) {
  const { epilogueId, signature, ...payload } = record;
  return payload;
}

function unsignedPayload(record) {
  const { signature, ...payload } = record;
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

function validateShape(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record) ||
      canonical(Object.keys(record).sort()) !== canonical(FIELDS) ||
      !COMMIT.test(record.commitSha || '') ||
      !HASH.test(record.handoffHash || '') ||
      !HASH.test(record.checkpointHash || '') ||
      !Number.isSafeInteger(record.activeDots) || record.activeDots < 0 ||
      !Number.isSafeInteger(record.drainedDots) || record.drainedDots < 0 ||
      record.drainedDots > record.activeDots ||
      !Number.isSafeInteger(record.pendingTasks) || record.pendingTasks < 0 ||
      !['shutdown', 'hold'].includes(record.decision) ||
      typeof record.timestamp !== 'string' ||
      !Number.isFinite(Date.parse(record.timestamp)) ||
      new Date(record.timestamp).toISOString() !== record.timestamp ||
      typeof record.epilogueId !== 'string' || !HASH.test(record.epilogueId) ||
      typeof record.signature !== 'string' || !record.signature) {
    throw new TypeError('epilogue_record_invalid');
  }
}

function build(input, privateKey) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('epilogue_input_invalid');
  }
  const payload = {
    commitSha: input.commitSha,
    handoffHash: input.handoffHash,
    checkpointHash: input.checkpointHash,
    activeDots: input.activeDots,
    drainedDots: input.drainedDots,
    pendingTasks: input.pendingTasks,
    decision: input.decision || 'shutdown',
    timestamp: input.timestamp
  };
  const record = { ...payload, epilogueId: sha256(payload) };
  validateShape({ ...record, signature: 'pending' });
  return { ...record, signature: signPayload(record, privateKey) };
}

function result(decision, reason, record) {
  return {
    ok: decision === 'shutdown',
    decision,
    reason,
    exitCode: decision === 'shutdown' ? 0 : decision === 'hold' ? 1 : 2,
    ...(record ? {
      epilogueId: record.epilogueId,
      commitSha: record.commitSha,
      activeDots: record.activeDots,
      drainedDots: record.drainedDots,
      pendingTasks: record.pendingTasks
    } : {})
  };
}

function evaluate(record, publicKey, options = {}) {
  try {
    validateShape(record);
    if (record.epilogueId !== sha256(identityPayload(record))) {
      return result('invalid', 'epilogue_id_mismatch');
    }
    if (options.expectedCommitSha &&
        (!COMMIT.test(options.expectedCommitSha) || record.commitSha !== options.expectedCommitSha)) {
      return result('invalid', 'commit_mismatch');
    }
    const signature = Buffer.from(record.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== record.signature) {
      return result('invalid', 'signature_invalid');
    }
    const key = publicKey && publicKey.type === 'public'
      ? publicKey : crypto.createPublicKey(publicKey);
    if (key.asymmetricKeyType !== 'ed25519' ||
        !crypto.verify(null, Buffer.from(canonical(unsignedPayload(record))), key, signature)) {
      return result('invalid', 'signature_invalid');
    }
    if (record.decision !== 'shutdown') {
      return result('hold', 'shutdown_not_authorized', record);
    }
    if (record.drainedDots < record.activeDots) {
      return result('hold', 'active_dots_not_fully_drained', record);
    }
    if (record.pendingTasks !== 0) {
      return result('hold', 'pending_tasks_remain', record);
    }
    return result('shutdown', 'graceful_shutdown_authorized', record);
  } catch (error) {
    return result('invalid', error.message || 'epilogue_record_invalid');
  }
}

module.exports = {
  canonical, sha256, build, evaluate, identityPayload, unsignedPayload, validateShape
};
