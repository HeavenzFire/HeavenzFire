'use strict';

const crypto = require('node:crypto');
const { verifyAnchorManifest } = require('./anchor-manifest.cjs');
const { verifyLedger } = require('./evidence-ledger.cjs');

const SCHEMA = 'heavenzfire.signed-evidence-anchor.v1';
const SHA256_RE = /^[a-f0-9]{64}$/;
const COMMIT_RE = /^[a-f0-9]{40}$/;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function requiredString(value, field, max = 256) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new TypeError(field + '_invalid');
  }
  return value.trim();
}

function publicKeyId(publicKey) {
  const key = publicKey && publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('anchor_key_must_be_ed25519');
  return crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
}

function normalizePayload(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('anchor_payload_invalid');
  if (input.schema !== SCHEMA) throw new TypeError('anchor_schema_invalid');
  const repository = requiredString(input.repository, 'repository', 200);
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new TypeError('anchor_repository_invalid');
  const branch = requiredString(input.branch, 'branch', 255);
  const commitSha = requiredString(input.commitSha, 'commitSha', 40);
  if (!COMMIT_RE.test(commitSha)) throw new TypeError('anchor_commit_sha_invalid');
  const ledgerSequence = input.ledgerSequence;
  if (!Number.isSafeInteger(ledgerSequence) || ledgerSequence < 1) throw new TypeError('anchor_ledger_sequence_invalid');
  const ledgerHeadHash = requiredString(input.ledgerHeadHash, 'ledgerHeadHash', 64);
  if (!SHA256_RE.test(ledgerHeadHash)) throw new TypeError('anchor_ledger_head_invalid');
  const ledgerHeadArtifactId = requiredString(input.ledgerHeadArtifactId, 'ledgerHeadArtifactId', 200);
  const manifestSha3_256 = requiredString(input.manifestSha3_256, 'manifestSha3_256', 64);
  if (!SHA256_RE.test(manifestSha3_256)) throw new TypeError('anchor_manifest_digest_invalid');
  const signerId = requiredString(input.signerId, 'signerId', 128);
  const issuedAt = requiredString(input.issuedAt, 'issuedAt', 64);
  if (!Number.isFinite(Date.parse(issuedAt)) || new Date(issuedAt).toISOString() !== issuedAt) {
    throw new TypeError('anchor_timestamp_invalid');
  }
  const previousAnchorHash = input.previousAnchorHash == null ? null : requiredString(input.previousAnchorHash, 'previousAnchorHash', 64);
  if (previousAnchorHash !== null && !SHA256_RE.test(previousAnchorHash)) throw new TypeError('anchor_previous_hash_invalid');
  return { schema: SCHEMA, repository, branch, commitSha, ledgerSequence, ledgerHeadHash,
    ledgerHeadArtifactId, manifestSha3_256, signerId, issuedAt, previousAnchorHash };
}

function anchorDigest(value) {
  return crypto.createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}

function assertManifestBindsLedgerHead(manifest, payload) {
  const entry = manifest.entries.find(item => item.artifactId === payload.ledgerHeadArtifactId);
  if (!entry || entry.sha256 !== payload.ledgerHeadHash) {
    throw new Error('anchor_manifest_does_not_bind_ledger_head');
  }
}

function assertLedgerMatches(ledgerPath, payload) {
  if (typeof ledgerPath !== 'string' || !ledgerPath.trim()) throw new Error('anchor_ledger_path_required');
  const result = verifyLedger(ledgerPath);
  if (result.count !== payload.ledgerSequence || result.headHash !== payload.ledgerHeadHash) {
    throw new Error('anchor_ledger_head_mismatch');
  }
  return result;
}

function createSignedEvidenceAnchor({ manifest, ledgerPath, repository, branch, commitSha, ledgerSequence,
  ledgerHeadHash, ledgerHeadArtifactId, signerId, privateKey, issuedAt = new Date().toISOString(),
  previousAnchorHash = null }) {
  const manifestCheck = verifyAnchorManifest(manifest);
  const payload = normalizePayload({
    schema: SCHEMA, repository, branch, commitSha, ledgerSequence, ledgerHeadHash,
    ledgerHeadArtifactId, manifestSha3_256: manifest.manifestSha3_256,
    signerId, issuedAt, previousAnchorHash
  });
  assertManifestBindsLedgerHead(manifest, payload);
  const ledgerCheck = assertLedgerMatches(ledgerPath, payload);
  const privateObject = privateKey && privateKey.type === 'private' ? privateKey : crypto.createPrivateKey(privateKey);
  if (privateObject.asymmetricKeyType !== 'ed25519') throw new TypeError('anchor_key_must_be_ed25519');
  const publicObject = crypto.createPublicKey(privateObject);
  const keyId = publicKeyId(publicObject);
  const signature = crypto.sign(null, Buffer.from(canonical(payload), 'utf8'), privateObject).toString('base64url');
  const envelope = { payload, keyId, signature };
  return Object.freeze({ ...envelope, anchorHash: anchorDigest(envelope), manifestCheck, ledgerCheck });
}

function verifySignedEvidenceAnchor(envelope, { publicKey, manifest, ledgerPath, expectedRepository, expectedBranch,
  expectedCommitSha, minimumSequence, expectedPreviousAnchorHash, now,
  maxClockSkewMs = MAX_CLOCK_SKEW_MS } = {}) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) throw new TypeError('anchor_envelope_invalid');
  if (!publicKey || !manifest || typeof ledgerPath !== 'string' || !ledgerPath.trim() || typeof expectedRepository !== 'string' ||
      typeof expectedBranch !== 'string' || typeof expectedCommitSha !== 'string' ||
      !Number.isSafeInteger(minimumSequence) || minimumSequence < 1 ||
      expectedPreviousAnchorHash === undefined || !Number.isFinite(now)) {
    throw new Error('anchor_trust_context_required');
  }
  if (!COMMIT_RE.test(expectedCommitSha)) throw new Error('anchor_expected_commit_invalid');
  if (expectedPreviousAnchorHash !== null && !SHA256_RE.test(expectedPreviousAnchorHash)) {
    throw new Error('anchor_expected_predecessor_invalid');
  }
  const manifestCheck = verifyAnchorManifest(manifest);
  const payload = normalizePayload(envelope.payload);
  if (manifest.manifestSha3_256 !== payload.manifestSha3_256) throw new Error('anchor_manifest_digest_mismatch');
  assertManifestBindsLedgerHead(manifest, payload);
  const ledgerCheck = assertLedgerMatches(ledgerPath, payload);
  const key = publicKey && publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
  const keyId = publicKeyId(key);
  if (envelope.keyId !== keyId) throw new Error('anchor_signer_key_mismatch');
  if (typeof envelope.signature !== 'string' || envelope.signature.length > 2048) throw new Error('anchor_signature_invalid');
  const signatureBytes = Buffer.from(envelope.signature, 'base64url');
  if (signatureBytes.toString('base64url') !== envelope.signature ||
      !crypto.verify(null, Buffer.from(canonical(payload), 'utf8'), key, signatureBytes)) {
    throw new Error('anchor_signature_invalid');
  }
  if (payload.repository !== expectedRepository) throw new Error('anchor_repository_mismatch');
  if (payload.branch !== expectedBranch) throw new Error('anchor_branch_mismatch');
  if (payload.commitSha !== expectedCommitSha) throw new Error('anchor_commit_mismatch');
  if (payload.ledgerSequence < minimumSequence) throw new Error('anchor_rollback_detected');
  if (expectedPreviousAnchorHash !== undefined && payload.previousAnchorHash !== expectedPreviousAnchorHash) {
    throw new Error('anchor_predecessor_mismatch');
  }
  const issued = Date.parse(payload.issuedAt);
  if (!Number.isFinite(now) || !Number.isFinite(maxClockSkewMs) || maxClockSkewMs < 0 ||
      issued > now + maxClockSkewMs) throw new Error('anchor_timestamp_outside_clock_skew');
  const expectedHash = anchorDigest({ payload, keyId: envelope.keyId, signature: envelope.signature });
  if (envelope.anchorHash !== expectedHash) throw new Error('anchor_digest_mismatch');
  return Object.freeze({ ok: true, repository: payload.repository, branch: payload.branch,
    commitSha: payload.commitSha, ledgerSequence: payload.ledgerSequence,
    ledgerHeadHash: payload.ledgerHeadHash, ledgerHeadArtifactId: payload.ledgerHeadArtifactId,
    manifestSha3_256: payload.manifestSha3_256, signerId: payload.signerId,
    keyId, anchorHash: expectedHash, issuedAt: payload.issuedAt, manifestCheck, ledgerCheck });
}

module.exports = { SCHEMA, canonical, createSignedEvidenceAnchor, verifySignedEvidenceAnchor, publicKeyId };
