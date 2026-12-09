'use strict';

// UF-TCP/0.3 Ed25519 task/result attestation.
// This module authenticates bindings and detects tampering. It does NOT prove
// worker honesty: a mandatory independent verifier must still validate output.
// Challenges use 96-bit CSPRNG nonces and expire within 5 seconds.
// Production deployments MUST inject a durable, atomic nonce store and an
// independently administered keyring. InMemoryNonceStore is test/dev only.

const {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify,
  createPrivateKey,
  createPublicKey
} = require('node:crypto');

const PROTOCOL = 'UF-TCP/0.3';
const MAX_CHALLENGE_TTL_MS = 5_000;
const DEFAULT_CHALLENGE_TTL_MS = 5_000;
const DEFAULT_CLOCK_SKEW_MS = 1_000;

function nonBlank(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function canonicalize(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('non_finite_number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) throw new TypeError('unsupported_array_prototype');
    if (seen.has(value)) throw new TypeError('cyclic_value');
    seen.add(value);
    if (Object.getOwnPropertySymbols(value).length) throw new TypeError('symbol_key_not_supported');
    const ownKeys = Reflect.ownKeys(value).filter(key => key !== 'length');
    if (ownKeys.some(key => typeof key !== 'string' || !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length)) {
      throw new TypeError('non_index_array_property');
    }
    const items = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor || descriptor.get || descriptor.set) throw new TypeError('sparse_or_accessor_array');
      items.push(canonicalize(descriptor.value, seen));
    }
    const encoded = '[' + items.join(',') + ']';
    seen.delete(value);
    return encoded;
  }
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
    throw new TypeError('unsupported_value_type');
  }
  if (seen.has(value)) throw new TypeError('cyclic_value');
  seen.add(value);
  if (Object.getOwnPropertySymbols(value).length) throw new TypeError('symbol_key_not_supported');
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const keys = Object.keys(value).sort();
  for (const key of keys) {
    if (key === '__proto__' || key === 'prototype') throw new TypeError('unsafe_object_key');
    const descriptor = descriptors[key];
    if (!descriptor || descriptor.get || descriptor.set) throw new TypeError('accessor_property_not_supported');
    if (descriptor.value === undefined || typeof descriptor.value === 'function' || typeof descriptor.value === 'symbol' || typeof descriptor.value === 'bigint') {
      throw new TypeError('unsupported_object_value');
    }
  }
  const encoded = '{' + keys.map(key => JSON.stringify(key) + ':' + canonicalize(value[key], seen)).join(',') + '}';
  seen.delete(value);
  return encoded;
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function digestJson(value) {
  return sha256(Buffer.from(canonicalize(value), 'utf8'));
}

function signingBytes(value) {
  return Buffer.from(canonicalize(value), 'utf8');
}

function keyId(ownerId, id) {
  if (!nonBlank(ownerId) || !nonBlank(id)) throw new TypeError('key_identity_invalid');
  return ownerId.trim() + ':' + id.trim();
}

function trustedPublicKey(keyring, ownerId, id) {
  if (!keyring || typeof keyring !== 'object') return null;
  let composite;
  try { composite = keyId(ownerId, id); }
  catch { return null; }
  const entryDescriptor = Object.getOwnPropertyDescriptor(keyring, composite);
  if (!entryDescriptor || entryDescriptor.get || entryDescriptor.set) return null;
  const entry = entryDescriptor.value;
  if (!entry || typeof entry !== 'object') return null;
  const publicDescriptor = Object.getOwnPropertyDescriptor(entry, 'publicKey');
  const revokedDescriptor = Object.getOwnPropertyDescriptor(entry, 'revoked');
  if (!publicDescriptor || publicDescriptor.get || publicDescriptor.set ||
      revokedDescriptor?.get || revokedDescriptor?.set || revokedDescriptor?.value === true ||
      !publicDescriptor.value) return null;
  try { return createPublicKey(publicDescriptor.value); }
  catch { return null; }
}

function decodeEd25519Signature(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(value)) return null;
  const decoded = Buffer.from(value, 'base64url');
  return decoded.length === 64 ? decoded : null;
}

function generateEd25519KeyPair() {
  const pair = generateKeyPairSync('ed25519');
  return Object.freeze({
    privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  });
}

function issueTaskChallenge({
  taskId,
  payload,
  coordinatorId,
  keyId: coordinatorKeyId,
  privateKey,
  now = Date.now(),
  ttlMs = DEFAULT_CHALLENGE_TTL_MS
}) {
  if (!nonBlank(taskId) || !nonBlank(coordinatorId) || !nonBlank(coordinatorKeyId)) throw new TypeError('challenge_identity_invalid');
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(ttlMs) || ttlMs < 1000 || ttlMs > MAX_CHALLENGE_TTL_MS) {
    throw new RangeError('challenge_time_window_invalid');
  }
  const challenge = Object.freeze({
    protocol: PROTOCOL,
    taskId: taskId.trim(),
    payloadSha256: digestJson(payload),
    nonce: randomBytes(12).toString('hex'),
    coordinatorId: coordinatorId.trim(),
    keyId: coordinatorKeyId.trim(),
    issuedAt: now,
    expiresAt: now + ttlMs
  });
  const signature = sign(null, signingBytes(challenge), createPrivateKey(privateKey)).toString('base64url');
  return Object.freeze({ challenge, signature });
}

function verifyTaskChallenge({ signedChallenge, coordinatorKeys, now = Date.now(), clockSkewMs = DEFAULT_CLOCK_SKEW_MS }) {
  if (!signedChallenge || !signedChallenge.challenge || !nonBlank(signedChallenge.signature)) {
    return { ok: false, reason: 'challenge_missing_or_malformed' };
  }
  const c = signedChallenge.challenge;
  if (c.protocol !== PROTOCOL || !nonBlank(c.taskId) || !/^[a-f0-9]{64}$/.test(c.payloadSha256 || '') ||
      !/^[a-f0-9]{24}$/.test(c.nonce || '') || !Number.isSafeInteger(c.issuedAt) ||
      !Number.isSafeInteger(c.expiresAt) || c.expiresAt <= c.issuedAt ||
      c.expiresAt - c.issuedAt > MAX_CHALLENGE_TTL_MS ||
      !nonBlank(c.coordinatorId) || !nonBlank(c.keyId)) {
    return { ok: false, reason: 'challenge_fields_invalid' };
  }
  const publicKey = trustedPublicKey(coordinatorKeys, c.coordinatorId, c.keyId);
  if (!publicKey) return { ok: false, reason: 'coordinator_key_untrusted_or_revoked' };
  const signature = decodeEd25519Signature(signedChallenge.signature);
  if (!signature) return { ok: false, reason: 'challenge_signature_malformed' };
  let challengeSignatureValid = false;
  try { challengeSignatureValid = verify(null, signingBytes(c), publicKey, signature); }
  catch { return { ok: false, reason: 'challenge_signature_malformed' }; }
  if (!challengeSignatureValid) return { ok: false, reason: 'challenge_signature_invalid' };
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(clockSkewMs) || clockSkewMs < 0) {
    return { ok: false, reason: 'verification_clock_invalid' };
  }
  if (now > c.expiresAt || now < c.issuedAt - clockSkewMs) return { ok: false, reason: 'challenge_expired_or_not_yet_valid' };
  return { ok: true, challenge: c };
}

function signWorkerResult({
  signedChallenge,
  output,
  evidence,
  workerId,
  keyId: workerKeyId,
  privateKey,
  issuedAt = Date.now()
}) {
  const c = signedChallenge && signedChallenge.challenge;
  if (!c || c.protocol !== PROTOCOL || !nonBlank(workerId) || !nonBlank(workerKeyId) || !Number.isSafeInteger(issuedAt)) {
    throw new TypeError('worker_result_input_invalid');
  }
  const outputSha256 = digestJson(output);
  const evidenceDigest = digestJson({ outputSha256, evidence });
  const statement = Object.freeze({
    protocol: PROTOCOL,
    taskId: c.taskId,
    payloadSha256: c.payloadSha256,
    nonce: c.nonce,
    challengeIssuedAt: c.issuedAt,
    expiresAt: c.expiresAt,
    workerId: workerId.trim(),
    keyId: workerKeyId.trim(),
    issuedAt,
    outputSha256,
    evidenceDigest
  });
  const signature = sign(null, signingBytes(statement), createPrivateKey(privateKey)).toString('base64url');
  return Object.freeze({ statement, signature });
}

function signVerifierAttestation({
  taskId,
  nonce,
  workerId,
  verifierId,
  keyId: verifierKeyId,
  executionId,
  isolationId,
  outputSha256,
  evidenceDigest,
  decision = 1,
  rationale,
  privateKey,
  issuedAt = Date.now()
}) {
  if (!nonBlank(taskId) || !/^[a-f0-9]{24}$/.test(nonce || '') || !nonBlank(workerId) ||
      !nonBlank(verifierId) || !nonBlank(verifierKeyId) || !nonBlank(executionId) ||
      !nonBlank(isolationId) || !/^[a-f0-9]{64}$/.test(outputSha256 || '') ||
      !/^[a-f0-9]{64}$/.test(evidenceDigest || '') || ![-1, 0, 1].includes(decision) ||
      !nonBlank(rationale) || !Number.isSafeInteger(issuedAt)) {
    throw new TypeError('verifier_attestation_input_invalid');
  }
  const statement = Object.freeze({
    protocol: PROTOCOL,
    taskId: taskId.trim(),
    nonce,
    workerId: workerId.trim(),
    verifierId: verifierId.trim(),
    keyId: verifierKeyId.trim(),
    executionId: executionId.trim(),
    isolationId: isolationId.trim(),
    outputSha256,
    evidenceDigest,
    decision,
    rationaleSha256: sha256(Buffer.from(rationale, 'utf8')),
    issuedAt
  });
  const signature = sign(null, signingBytes(statement), createPrivateKey(privateKey)).toString('base64url');
  return Object.freeze({ statement, signature });
}

function verifyVerifierAttestations({
  attestations,
  verifierKeys,
  taskId,
  nonce,
  workerId,
  coordinatorId,
  outputSha256,
  evidenceDigest,
  coordinatorPublicKey,
  workerPublicKey,
  now,
  challengeIssuedAt,
  expiresAt,
  minimum = 2
}) {
  if (!Array.isArray(attestations) || attestations.length < minimum) {
    return { ok: false, reason: 'two_independent_verifier_attestations_required' };
  }
  const identities = new Set();
  const keyIds = new Set();
  const executions = new Set();
  const isolations = new Set();
  const publicKeyFingerprints = new Set();
  const roleKeyFingerprints = new Set([
    coordinatorPublicKey.export({ type: 'spki', format: 'der' }).toString('hex'),
    workerPublicKey.export({ type: 'spki', format: 'der' }).toString('hex')
  ]);
  for (const item of attestations) {
    const s = item && item.statement;
    if (!s || s.protocol !== PROTOCOL || s.taskId !== taskId || s.nonce !== nonce ||
        s.workerId !== workerId || s.outputSha256 !== outputSha256 || s.evidenceDigest !== evidenceDigest ||
        s.decision !== 1 || !nonBlank(s.verifierId) || !nonBlank(s.keyId) ||
        !nonBlank(s.executionId) || !nonBlank(s.isolationId) ||
        s.verifierId === workerId || s.verifierId === coordinatorId ||
        !Number.isSafeInteger(s.issuedAt) || s.issuedAt < challengeIssuedAt - DEFAULT_CLOCK_SKEW_MS ||
        s.issuedAt > now + DEFAULT_CLOCK_SKEW_MS || s.issuedAt > expiresAt) {
      return { ok: false, reason: 'verifier_attestation_binding_or_decision_invalid' };
    }
    const publicKey = trustedPublicKey(verifierKeys, s.verifierId, s.keyId);
    if (!publicKey) return { ok: false, reason: 'verifier_key_untrusted_or_revoked' };
    const signature = decodeEd25519Signature(item.signature);
    if (!signature) return { ok: false, reason: 'verifier_signature_malformed' };
    let valid = false;
    try { valid = verify(null, signingBytes(s), publicKey, signature); }
    catch { return { ok: false, reason: 'verifier_signature_malformed' }; }
    if (!valid) return { ok: false, reason: 'verifier_signature_invalid' };
    const fingerprint = publicKey.export({ type: 'spki', format: 'der' }).toString('hex');
    if (roleKeyFingerprints.has(fingerprint)) return { ok: false, reason: 'verifier_key_reused_across_roles' };
    identities.add(s.verifierId);
    keyIds.add(s.verifierId + ':' + s.keyId);
    executions.add(s.executionId);
    isolations.add(s.isolationId);
    publicKeyFingerprints.add(fingerprint);
  }
  if (identities.size !== attestations.length || keyIds.size !== attestations.length ||
      executions.size !== attestations.length || isolations.size !== attestations.length ||
      publicKeyFingerprints.size !== attestations.length || identities.size < minimum) {
    return { ok: false, reason: 'verifier_independence_insufficient' };
  }
  return { ok: true, count: attestations.length };
}

class InMemoryNonceStore {
  constructor() {
    this.used = new Map();
  }

  async consume(nonce, expiresAt, now = Date.now()) {
    if (!/^[a-f0-9]{24}$/.test(nonce || '') || !Number.isSafeInteger(expiresAt) || !Number.isSafeInteger(now)) {
      throw new TypeError('nonce_record_invalid');
    }
    for (const [key, expiry] of this.used) if (expiry <= now) this.used.delete(key);
    if (this.used.has(nonce)) return false;
    this.used.set(nonce, expiresAt);
    return true;
  }
}

async function verifyWorkerResult({
  signedChallenge,
  signedResult,
  payload,
  output,
  evidence,
  coordinatorKeys,
  workerKeys,
  verifierKeys,
  verifierAttestations,
  nonceStore,
  verifyOutput,
  now = Date.now(),
  clockSkewMs = DEFAULT_CLOCK_SKEW_MS
}) {
  const challengeCheck = verifyTaskChallenge({ signedChallenge, coordinatorKeys, now, clockSkewMs });
  if (!challengeCheck.ok) return { decision: 0, label: 'ABSTAIN', reason: challengeCheck.reason };
  const c = challengeCheck.challenge;
  const s = signedResult && signedResult.statement;
  if (!s || !nonBlank(s.workerId) || !nonBlank(s.keyId) || !nonBlank(signedResult.signature)) {
    return { decision: 0, label: 'ABSTAIN', reason: 'worker_attestation_missing_or_malformed' };
  }
  let payloadDigest;
  try { payloadDigest = digestJson(payload); }
  catch { return { decision: 0, label: 'ABSTAIN', reason: 'task_payload_not_canonical_json' }; }
  if (payloadDigest !== c.payloadSha256 || s.taskId !== c.taskId || s.payloadSha256 !== c.payloadSha256 ||
      s.nonce !== c.nonce || s.challengeIssuedAt !== c.issuedAt || s.expiresAt !== c.expiresAt ||
      s.protocol !== PROTOCOL) {
    return { decision: -1, label: 'REJECT', reason: 'task_binding_mismatch' };
  }
  const publicKey = trustedPublicKey(workerKeys, s.workerId, s.keyId);
  if (!publicKey) return { decision: -1, label: 'REJECT', reason: 'worker_key_untrusted_or_revoked' };
  const coordinatorPublicKey = trustedPublicKey(coordinatorKeys, c.coordinatorId, c.keyId);
  if (s.workerId === c.coordinatorId ||
      publicKey.export({ type: 'spki', format: 'der' }).equals(coordinatorPublicKey.export({ type: 'spki', format: 'der' }))) {
    return { decision: -1, label: 'REJECT', reason: 'coordinator_worker_identity_or_key_reuse' };
  }
  if (!Number.isSafeInteger(s.issuedAt) || s.issuedAt < c.issuedAt - clockSkewMs || s.issuedAt > c.expiresAt ||
      now > c.expiresAt || now < c.issuedAt - clockSkewMs) {
    return { decision: -1, label: 'REJECT', reason: 'worker_result_expired_or_outside_challenge_window' };
  }
  let outputSha256;
  let evidenceDigest;
  try {
    outputSha256 = digestJson(output);
    evidenceDigest = digestJson({ outputSha256, evidence });
  } catch {
    return { decision: 0, label: 'ABSTAIN', reason: 'output_or_evidence_not_canonical_json' };
  }
  if (s.outputSha256 !== outputSha256 || s.evidenceDigest !== evidenceDigest) {
    return { decision: -1, label: 'REJECT', reason: 'output_or_evidence_digest_mismatch' };
  }
  const signature = decodeEd25519Signature(signedResult.signature);
  if (!signature) return { decision: -1, label: 'REJECT', reason: 'worker_signature_malformed' };
  let workerSignatureValid = false;
  try { workerSignatureValid = verify(null, signingBytes(s), publicKey, signature); }
  catch { return { decision: -1, label: 'REJECT', reason: 'worker_signature_malformed' }; }
  if (!workerSignatureValid) {
    return { decision: -1, label: 'REJECT', reason: 'worker_signature_invalid' };
  }
  if (!nonceStore || typeof nonceStore.consume !== 'function') {
    return { decision: 0, label: 'ABSTAIN', reason: 'durable_replay_store_required' };
  }
  if (typeof verifyOutput !== 'function') {
    return { decision: 0, label: 'ABSTAIN', reason: 'independent_output_verifier_required', outputSha256, evidenceDigest };
  }
  let independentlyVerified;
  try {
    independentlyVerified = await verifyOutput({ task: { taskId: c.taskId, payload }, output, evidence, outputSha256, evidenceDigest });
  } catch {
    return { decision: 0, label: 'ABSTAIN', reason: 'independent_verifier_error', outputSha256, evidenceDigest };
  }
  if (independentlyVerified === false) {
    return { decision: -1, label: 'REJECT', reason: 'independent_output_verification_failed', workerId: s.workerId, outputSha256, evidenceDigest };
  }
  if (independentlyVerified !== true) {
    return { decision: 0, label: 'ABSTAIN', reason: 'independent_verifier_did_not_return_boolean', outputSha256, evidenceDigest };
  }
  const verifierCheck = verifyVerifierAttestations({
    attestations: verifierAttestations,
    verifierKeys,
    taskId: c.taskId,
    nonce: c.nonce,
    workerId: s.workerId,
    coordinatorId: c.coordinatorId,
    outputSha256,
    evidenceDigest,
    coordinatorPublicKey,
    workerPublicKey: publicKey,
    now,
    challengeIssuedAt: c.issuedAt,
    expiresAt: c.expiresAt
  });
  if (!verifierCheck.ok) {
    return { decision: 0, label: 'ABSTAIN', reason: verifierCheck.reason, outputSha256, evidenceDigest };
  }
  // The store's consume operation must be atomic across verifier instances.
  let consumed;
  try { consumed = await nonceStore.consume(c.nonce, c.expiresAt, now); }
  catch { return { decision: 0, label: 'ABSTAIN', reason: 'replay_store_unavailable', outputSha256, evidenceDigest }; }
  if (!consumed) return { decision: -1, label: 'REJECT', reason: 'nonce_replay_detected' };
  return { decision: 1, label: 'ACCEPT', reason: 'worker_signature_and_two_independent_verifier_attestations_passed', workerId: s.workerId, verifierCount: verifierCheck.count, outputSha256, evidenceDigest };
}

function createAuditRecord(previousHash, event, createdAt = Date.now()) {
  if (previousHash !== null && !/^[a-f0-9]{64}$/.test(previousHash || '')) throw new TypeError('audit_previous_hash_invalid');
  if (!Number.isSafeInteger(createdAt)) throw new TypeError('audit_timestamp_invalid');
  const body = { protocol: PROTOCOL, previousHash, createdAt, event };
  return Object.freeze({ ...body, hash: digestJson(body) });
}

function verifyAuditChain(records) {
  if (!Array.isArray(records)) return { ok: false, index: -1, reason: 'audit_chain_not_array' };
  let previousHash = null;
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i];
    if (!record || record.previousHash !== previousHash) return { ok: false, index: i, reason: 'audit_link_mismatch' };
    const { hash, ...body } = record;
    try {
      if (typeof hash !== 'string' || digestJson(body) !== hash) return { ok: false, index: i, reason: 'audit_record_digest_mismatch' };
    } catch {
      return { ok: false, index: i, reason: 'audit_record_not_canonical_json' };
    }
    previousHash = hash;
  }
  return { ok: true, count: records.length, head: previousHash };
}

module.exports = {
  PROTOCOL,
  MAX_CHALLENGE_TTL_MS,
  DEFAULT_CHALLENGE_TTL_MS,
  generateEd25519KeyPair,
  digestJson,
  canonicalize,
  issueTaskChallenge,
  verifyTaskChallenge,
  signWorkerResult,
  signVerifierAttestation,
  verifyVerifierAttestations,
  InMemoryNonceStore,
  verifyWorkerResult,
  createAuditRecord,
  verifyAuditChain
};
