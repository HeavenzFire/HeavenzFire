'use strict';

const crypto = require('node:crypto');
const { verifyReceipt } = require('../../tools/green-receipt/verify-receipt.cjs');
const { verifyCheckpoint } = require('../../services/swarm-checkpoint/checkpoint.js');

const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const QUEUE_BYPASS_MS = 15 * 60 * 1000;
const RUNNING_REJECT_MS = 5 * 60 * 1000;

function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new TypeError('non_json_value');
    return encoded;
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}

function sha256(value) {
  return crypto.createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}

function verifySignature(payload, signature, publicKey) {
  try {
    const sig = Buffer.from(signature, 'base64');
    return sig.length === 64 && crypto.verify(null, Buffer.from(canonical(payload)), publicKey, sig);
  } catch {
    return false;
  }
}

function unsignedManifest(manifest) {
  const { signature, ...payload } = manifest;
  return payload;
}

function reject(reason) {
  return { decision: 'reject', ok: false, reason, exitCode: 2 };
}

function evaluate(manifest, options = {}) {
  const now = options.now === undefined ? Date.now() : options.now;
  const queueAgeMs = options.queueAgeMs;
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return reject('manifest_shape');
  const payload = unsignedManifest(manifest);
  if (payload.version !== 1 || typeof payload.manifestId !== 'string' || !payload.manifestId.trim() ||
      !COMMIT.test(payload.commitSha || '') || !Number.isSafeInteger(payload.ciRunId) || payload.ciRunId <= 0 ||
      !HASH.test(payload.receiptHash || '') || !HASH.test(payload.checkpointHash || '') ||
      !['queued', 'running'].includes(payload.queueStatus) ||
      !['bypass', 'wait', 'reject'].includes(payload.decision) ||
      typeof manifest.signature !== 'string') return reject('manifest_shape');

  const manifestKey = options.manifestPublicKey || options.publicKey;
  const receiptKey = options.receiptPublicKey || options.publicKey;
  const checkpointKey = options.checkpointPublicKey || options.publicKey;
  if (!manifestKey || !verifySignature(payload, manifest.signature, manifestKey)) return reject('manifest_signature_invalid');
  if (!COMMIT.test(options.expectedCommit || '') || payload.commitSha !== options.expectedCommit) return reject('commit_mismatch');
  if (!Number.isFinite(queueAgeMs) || queueAgeMs < 0) return reject('queue_age_invalid');

  const { receipt, checkpoint } = options;
  if (!receipt || typeof receipt !== 'object' || sha256(receipt) !== payload.receiptHash) return reject('receipt_hash_mismatch');
  const receiptResult = verifyReceipt(receipt, receiptKey, options.expectedCommit, now);
  if (!receiptResult.ok) {
    const reason = receiptResult.reason === 'receipt_expired_or_future' ? 'receipt_expired' : receiptResult.reason;
    return reject(reason);
  }

  if (!checkpoint || typeof checkpoint !== 'object' || sha256(checkpoint) !== payload.checkpointHash) return reject('checkpoint_hash_mismatch');
  if (checkpoint.commitSha !== options.expectedCommit) return reject('checkpoint_commit_mismatch');
  if (!HASH.test(options.expectedParentHash || '') || checkpoint.parentHash !== options.expectedParentHash) return reject('checkpoint_parent_mismatch');
  const checkpointResult = verifyCheckpoint(checkpoint, checkpointKey, {
    now,
    maxAgeMs: Number.POSITIVE_INFINITY,
    expectedParentHash: options.expectedParentHash
  });
  if (!checkpointResult.ok) return reject('checkpoint_' + checkpointResult.reason);

  let decision, reason;
  if (payload.queueStatus === 'running') {
    if (queueAgeMs < RUNNING_REJECT_MS) return reject('running_too_recent');
    decision = 'wait';
    reason = 'run_already_started';
  } else if (queueAgeMs > QUEUE_BYPASS_MS) {
    decision = 'bypass';
    reason = 'queue_exceeded_900_seconds';
  } else {
    decision = 'wait';
    reason = 'queue_below_bypass_threshold';
  }

  if (payload.decision !== decision) return reject('signed_decision_mismatch');
  return { ok: decision === 'bypass', decision, reason, exitCode: decision === 'bypass' ? 0 : 1,
    manifestId: payload.manifestId, ciRunId: payload.ciRunId, queueAgeMs,
    receiptAgeMs: receiptResult.ageMs, checkpointHash: checkpoint.ledgerHash };
}

function signManifest(fields, privateKey) {
  const payload = { ...fields };
  delete payload.signature;
  const key = privateKey && privateKey.type === 'private' ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return { ...payload, signature: crypto.sign(null, Buffer.from(canonical(payload)), key).toString('base64') };
}

module.exports = { canonical, sha256, signManifest, evaluate, QUEUE_BYPASS_MS, RUNNING_REJECT_MS, DAY_MS };
