'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { verifyArchiveFile } = require('../../tools/archive-attestation-cli.cjs');
const { PeerLinkKeyRegistry } = require('../PeerLink/peerlink-key-registry.cjs');
const { generateEd25519KeyPair } = require('./signed-packet-auth.cjs');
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


test('archive attestations can use the same opaque key-custody provider as PeerLink', async () => {
  const keys = new Map();
  const custody = {
    async createKeyPair() {
      const pair = generateEd25519KeyPair(), handle = crypto.randomUUID();
      keys.set(handle, crypto.createPrivateKey(pair.privateKey));
      return { publicKey: pair.publicKey, keyHandle: handle };
    },
    sign(handle, bytes) { return crypto.sign(null, bytes, keys.get(handle)); },
    async destroy(handle) { keys.delete(handle); }
  };
  const registry = new PeerLinkKeyRegistry({
    filePath: require('node:path').join(require('node:os').tmpdir(), 'hf-attestation-' + crypto.randomUUID() + '.json'),
    custodyProvider: custody
  });
  try {
    const senderId = 'archive-owner', chainId = 'archive-attestation';
    const key = await registry.rotate({ senderId, chainId });
    const archiveBytes = Buffer.from('archive signed through the DPAPI-compatible provider contract');
    const attestation = createArchiveAttestation({
      archiveBytes, signerId: senderId, keyId: key.keyId, createdAt: 'explicit-test-time',
      sign: bytes => registry.signDetached({ senderId, chainId, keyId: key.keyId, bytes }).signature
    });
    assert.equal(verifyArchiveAttestation({ archiveBytes, attestation, keyring: registry.keyring() }).ok, true);
    await registry.revoke({ senderId, keyId: key.keyId });
    assert.equal(verifyArchiveAttestation({ archiveBytes, attestation, keyring: registry.keyring() }).reason,
      'signing_key_untrusted_or_revoked');
  } finally {
    registry.close();
    for (const file of [registry.filePath, registry.lockPath]) { try { require('node:fs').unlinkSync(file); } catch {} }
  }
});


test('archive verification CLI checks detached signature against the live trust registry', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-archive-cli-'));
  const registryPath = path.join(dir, 'trusted-keys.json');
  const archivePath = path.join(dir, 'snapshot.hfarchive');
  const attestationPath = archivePath + '.attestation.json';
  const keys = new Map();
  const custody = {
    async createKeyPair() {
      const pair = generateEd25519KeyPair(), handle = crypto.randomUUID();
      keys.set(handle, crypto.createPrivateKey(pair.privateKey));
      return { publicKey: pair.publicKey, keyHandle: handle };
    },
    sign(handle, bytes) { return crypto.sign(null, bytes, keys.get(handle)); },
    async destroy(handle) { keys.delete(handle); }
  };
  const registry = new PeerLinkKeyRegistry({ filePath: registryPath, custodyProvider: custody });
  try {
    const senderId = 'archive-cli-owner', chainId = 'archive-cli';
    const key = await registry.rotate({ senderId, chainId });
    const archiveBytes = Buffer.from('CLI verification test archive');
    fs.writeFileSync(archivePath, archiveBytes);
    const attestation = createArchiveAttestation({
      archiveBytes, signerId: senderId, keyId: key.keyId, createdAt: 'test-time',
      sign: message => registry.signDetached({ senderId, chainId, keyId: key.keyId, bytes: message }).signature
    });
    fs.writeFileSync(attestationPath, JSON.stringify(attestation));
    registry.close();
    const verified = verifyArchiveFile(archivePath, attestationPath, { registryPath });
    assert.equal(verified.ok, true);
    assert.equal(verified.trustedTime, false);
    fs.appendFileSync(archivePath, 'tamper');
    assert.equal(verifyArchiveFile(archivePath, attestationPath, { registryPath }).ok, false);
  } finally {
    try { registry.close(); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
