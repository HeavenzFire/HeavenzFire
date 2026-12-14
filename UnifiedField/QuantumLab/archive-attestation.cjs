'use strict';

const crypto = require('node:crypto');
const { canonicalize } = require('./signed-packet-auth.cjs');
const FORMAT = 'heavenzfire.archive-attestation.v1';
const DOMAIN = Buffer.from('HEAVENZFIRE\\0ARCHIVE-ATTESTATION\\0V1\\0', 'utf8');
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function fail(code) { const error = new Error(code); error.code = code; throw error; }
function digest(algorithm, bytes) { return crypto.createHash(algorithm).update(bytes).digest('hex'); }
function signingBytes(core) { return Buffer.concat([DOMAIN, Buffer.from(canonicalize(core), 'utf8')]); }
function keyEntry(keyring, signerId, keyId) {
  if (!keyring || typeof keyring !== 'object') return null;
  const d = Object.getOwnPropertyDescriptor(keyring, JSON.stringify([signerId, keyId]));
  if (!d || d.get || d.set || !d.value || typeof d.value !== 'object') return null;
  const entry = d.value;
  if (entry.revoked === true || typeof entry.publicKey !== 'string') return null;
  try {
    const key = crypto.createPublicKey(entry.publicKey);
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch { return null; }
}

function createArchiveAttestation({ archiveBytes, signerId, keyId, createdAt, sign, timestampToken = null }) {
  if (!Buffer.isBuffer(archiveBytes)) fail('archive_bytes_required');
  if (typeof signerId !== 'string' || !ID.test(signerId) || typeof keyId !== 'string' || !ID.test(keyId)) fail('attestation_identity_invalid');
  if (typeof createdAt !== 'string' || !createdAt.trim()) fail('explicit_created_at_required');
  if (typeof sign !== 'function') fail('opaque_signing_provider_required');
  let token = null;
  if (timestampToken !== null) {
    const bytes = Buffer.isBuffer(timestampToken) ? timestampToken : Buffer.from(String(timestampToken), 'base64');
    if (!bytes.length || bytes.length > 16384) fail('timestamp_token_invalid');
    token = bytes.toString('base64');
  }
  const core = {
    format: FORMAT,
    archive: { sha256: digest('sha256', archiveBytes), sha512: digest('sha512', archiveBytes), size_bytes: archiveBytes.length },
    signer: { id: signerId, key_id: keyId },
    created_at: createdAt,
    timestamp_token: token
  };
  const signature = sign(signingBytes(core));
  if (signature && typeof signature.then === 'function') fail('async_signer_not_supported');
  if (!Buffer.isBuffer(signature) || signature.length !== 64) fail('invalid_ed25519_signature');
  return Object.freeze({ ...core, signature: signature.toString('base64url') });
}

function verifyArchiveAttestation({ archiveBytes, attestation, keyring, timestampVerifier, requireTrustedTime = false }) {
  try {
    if (!Buffer.isBuffer(archiveBytes) || !attestation || typeof attestation !== 'object' || Array.isArray(attestation)) {
      return { ok: false, reason: 'attestation_input_invalid', authorshipVerified: false, trustedTimeVerified: false };
    }
    const required = ['format', 'archive', 'signer', 'created_at', 'timestamp_token', 'signature'];
    if (Object.keys(attestation).sort().join('|') !== required.sort().join('|') ||
        attestation.format !== FORMAT || !attestation.archive || !attestation.signer ||
        typeof attestation.created_at !== 'string' || typeof attestation.signature !== 'string') {
      return { ok: false, reason: 'attestation_shape_invalid', authorshipVerified: false, trustedTimeVerified: false };
    }
    const actual = { sha256: digest('sha256', archiveBytes), sha512: digest('sha512', archiveBytes), size_bytes: archiveBytes.length };
    if (canonicalize(actual) !== canonicalize(attestation.archive)) {
      return { ok: false, reason: 'archive_digest_mismatch', authorshipVerified: false, trustedTimeVerified: false };
    }
    const signerId = attestation.signer.id, keyId = attestation.signer.key_id;
    if (typeof signerId !== 'string' || !ID.test(signerId) || typeof keyId !== 'string' || !ID.test(keyId)) {
      return { ok: false, reason: 'attestation_identity_invalid', authorshipVerified: false, trustedTimeVerified: false };
    }
    const key = keyEntry(keyring, signerId, keyId);
    if (!key) return { ok: false, reason: 'signing_key_untrusted_or_revoked', authorshipVerified: false, trustedTimeVerified: false };
    const signature = Buffer.from(attestation.signature, 'base64url');
    if (signature.length !== 64) return { ok: false, reason: 'signature_malformed', authorshipVerified: false, trustedTimeVerified: false };
    const core = { format: attestation.format, archive: attestation.archive, signer: attestation.signer,
      created_at: attestation.created_at, timestamp_token: attestation.timestamp_token };
    if (!crypto.verify(null, signingBytes(core), key, signature)) {
      return { ok: false, reason: 'signature_invalid', authorshipVerified: false, trustedTimeVerified: false };
    }
    let trustedTimeVerified = false;
    if (attestation.timestamp_token && typeof timestampVerifier === 'function') {
      try {
        trustedTimeVerified = timestampVerifier(Buffer.from(attestation.timestamp_token, 'base64'), {
          archiveDigest: actual.sha256, createdAt: attestation.created_at, signerId, keyId
        }) === true;
      } catch { trustedTimeVerified = false; }
    }
    if (requireTrustedTime && !trustedTimeVerified) {
      return { ok: false, reason: 'trusted_timestamp_required', authorshipVerified: true, trustedTimeVerified: false };
    }
    return { ok: true, reason: null, authorshipVerified: true, trustedTimeVerified };
  } catch {
    return { ok: false, reason: 'attestation_verification_failed', authorshipVerified: false, trustedTimeVerified: false };
  }
}

module.exports = { FORMAT, createArchiveAttestation, verifyArchiveAttestation };
