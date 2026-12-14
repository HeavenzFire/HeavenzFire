'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createArchiveAttestation, verifyArchiveAttestation } = require('./archive-attestation.cjs');

test('archive attestation verifies authorship with an explicitly trusted Ed25519 key', () => {
  const pair = crypto.generateKeyPairSync('ed25519');
  const archiveBytes = Buffer.from('canonical archive bytes');
  const attestation = createArchiveAttestation({
    archiveBytes, signerId: 'archive-owner', keyId: 'archive-key-1',
    createdAt: '2026-12-14T00:00:00Z',
    sign: bytes => crypto.sign(null, bytes, pair.privateKey)
  });
  const keyring = { [JSON.stringify(['archive-owner', 'archive-key-1'])]: {
    publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(), revoked: false
  } };
  const result = verifyArchiveAttestation({ archiveBytes, attestation, keyring });
  assert.deepEqual(result, { ok: true, reason: null, authorshipVerified: true, trustedTimeVerified: false });
});

test('archive attestation rejects archive substitution, signature tampering and revoked keys', () => {
  const pair = crypto.generateKeyPairSync('ed25519');
  const archiveBytes = Buffer.from('archive A');
  const attestation = createArchiveAttestation({
    archiveBytes, signerId: 'archive-owner', keyId: 'archive-key-1',
    createdAt: 'explicit-time', sign: bytes => crypto.sign(null, bytes, pair.privateKey)
  });
  const publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const keyring = { [JSON.stringify(['archive-owner', 'archive-key-1'])]: { publicKey, revoked: false } };
  assert.equal(verifyArchiveAttestation({ archiveBytes: Buffer.from('archive B'), attestation, keyring }).reason, 'archive_digest_mismatch');
  const bad = { ...attestation, signature: 'A'.repeat(86) };
  assert.equal(verifyArchiveAttestation({ archiveBytes, attestation: bad, keyring }).ok, false);
  const revoked = { [JSON.stringify(['archive-owner', 'archive-key-1'])]: { publicKey, revoked: true } };
  assert.equal(verifyArchiveAttestation({ archiveBytes, attestation, keyring: revoked }).reason, 'signing_key_untrusted_or_revoked');
});

test('trusted time is never inferred from created_at; external timestamp verifier is mandatory', () => {
  const pair = crypto.generateKeyPairSync('ed25519');
  const archiveBytes = Buffer.from('archive with TSA evidence');
  const token = Buffer.from('test-only-timestamp-token');
  const attestation = createArchiveAttestation({
    archiveBytes, signerId: 'archive-owner', keyId: 'archive-key-1',
    createdAt: '2026-12-14T00:00:00Z', timestampToken: token,
    sign: bytes => crypto.sign(null, bytes, pair.privateKey)
  });
  const keyring = { [JSON.stringify(['archive-owner', 'archive-key-1'])]: {
    publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(), revoked: false
  } };
  assert.equal(verifyArchiveAttestation({ archiveBytes, attestation, keyring, requireTrustedTime: true }).reason,
    'trusted_timestamp_required');
  const verified = verifyArchiveAttestation({
    archiveBytes, attestation, keyring, requireTrustedTime: true,
    timestampVerifier: (received, context) => received.equals(token) && context.archiveDigest.length === 64
  });
  assert.equal(verified.ok, true);
  assert.equal(verified.trustedTimeVerified, true);
});
