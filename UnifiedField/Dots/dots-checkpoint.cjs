'use strict';

const crypto = require('node:crypto');

const DOMAIN = 'heavenzfire.dots.ledger-checkpoint.v1';
const BRANCH = 'hardbake/local-orchestrator-dots';
const REPOSITORY = 'HeavenzFire/HeavenzFire';

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonicalize(value[key]);
    return out;
  }
  return value;
}
function canonicalJson(value) { return JSON.stringify(canonicalize(value)); }
function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function asPrivateKey(value) { return value && value.type === 'private' ? value : crypto.createPrivateKey(value); }
function asPublicKey(value) { return value && value.type === 'public' ? value : crypto.createPublicKey(value); }

function createSignedCheckpoint(status, privateKey, options = {}) {
  if (!status || !Number.isSafeInteger(status.sequence) || status.sequence < 0 ||
      !/^[a-f0-9]{64}$/i.test(status.headHash || '') || !Number.isSafeInteger(status.taskCount) ||
      status.taskCount < 0 || typeof status.paused !== 'boolean') {
    throw new TypeError('dots_checkpoint_status_invalid');
  }
  const key = asPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('dots_checkpoint_requires_ed25519');
  const publicKey = crypto.createPublicKey(key);
  const payload = {
    domain: DOMAIN,
    repository: options.repository || REPOSITORY,
    branch: options.branch || BRANCH,
    sequence: status.sequence,
    headHash: status.headHash.toLowerCase(),
    taskCount: status.taskCount,
    paused: status.paused,
    issuedAt: Number.isSafeInteger(options.issuedAt) ? options.issuedAt : Date.now(),
    signerFingerprint: sha256(publicKey.export({ type: 'spki', format: 'der' }))
  };
  if (payload.repository !== REPOSITORY || payload.branch !== BRANCH) throw new Error('dots_checkpoint_scope_not_allowed');
  return Object.freeze({
    ...payload,
    signature: crypto.sign(null, Buffer.from(canonicalJson(payload)), key).toString('base64')
  });
}

function verifySignedCheckpoint(checkpoint, publicKey, expectedStatus) {
  if (!checkpoint || typeof checkpoint !== 'object' || Array.isArray(checkpoint) ||
      checkpoint.domain !== DOMAIN || checkpoint.repository !== REPOSITORY || checkpoint.branch !== BRANCH ||
      !Number.isSafeInteger(checkpoint.sequence) || checkpoint.sequence < 0 ||
      !/^[a-f0-9]{64}$/i.test(checkpoint.headHash || '') ||
      !Number.isSafeInteger(checkpoint.taskCount) || checkpoint.taskCount < 0 ||
      typeof checkpoint.paused !== 'boolean' || !Number.isSafeInteger(checkpoint.issuedAt) ||
      typeof checkpoint.signature !== 'string') return false;
  let key;
  try { key = asPublicKey(publicKey); } catch { return false; }
  if (key.asymmetricKeyType !== 'ed25519') return false;
  const payload = { ...checkpoint };
  delete payload.signature;
  const fingerprint = sha256(key.export({ type: 'spki', format: 'der' }));
  if (checkpoint.signerFingerprint !== fingerprint) return false;
  let signature;
  try { signature = Buffer.from(checkpoint.signature, 'base64'); } catch { return false; }
  if (!crypto.verify(null, Buffer.from(canonicalJson(payload)), key, signature)) return false;
  if (expectedStatus && (checkpoint.sequence !== expectedStatus.sequence ||
      checkpoint.headHash !== expectedStatus.headHash ||
      checkpoint.taskCount !== expectedStatus.taskCount ||
      checkpoint.paused !== expectedStatus.paused)) return false;
  return true;
}

module.exports = { DOMAIN, BRANCH, REPOSITORY, createSignedCheckpoint, verifySignedCheckpoint };
