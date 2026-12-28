'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createAnchorManifest } = require('./anchor-manifest.cjs');
const { createSignedEvidenceAnchor, verifySignedEvidenceAnchor } = require('./signed-evidence-anchor.cjs');

const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const keys = crypto.generateKeyPairSync('ed25519');
const manifest = createAnchorManifest({
  entries: [{ artifactId: 'ledger-head-42', sha256: digest('ledger-artifact') }],
  createdAt: '2026-12-28T12:00:00.000Z'
});
const base = {
  manifest, repository: 'HeavenzFire/HeavenzFire', branch: 'fix/hive-orchestrator-ready',
  commitSha: 'a'.repeat(40), ledgerSequence: 42, ledgerHeadHash: digest('ledger-head'),
  signerId: 'operator-key-01', privateKey: keys.privateKey,
  issuedAt: '2026-12-28T12:00:00.000Z'
};
const now = Date.parse('2026-12-28T12:01:00.000Z');

function signed(overrides = {}) {
  return createSignedEvidenceAnchor({ ...base, ...overrides });
}

test('creates and verifies a branch-, commit-, ledger-, manifest- and signer-bound Ed25519 anchor', () => {
  const anchor = signed();
  const verified = verifySignedEvidenceAnchor(anchor, {
    publicKey: keys.publicKey, expectedRepository: base.repository,
    expectedBranch: base.branch, expectedCommitSha: base.commitSha,
    minimumSequence: 42, now
  });
  assert.equal(verified.ok, true);
  assert.equal(verified.ledgerSequence, 42);
  assert.equal(verified.ledgerHeadHash, base.ledgerHeadHash);
  assert.equal(verified.keyId.length, 64);
});

test('rejects payload, signature, anchor digest, and wrong-key tampering', () => {
  const anchor = signed();
  const changedPayload = structuredClone(anchor);
  changedPayload.payload.branch = 'main';
  assert.throws(() => verifySignedEvidenceAnchor(changedPayload, { publicKey: keys.publicKey, now }), /signature_invalid/);
  const changedSignature = { ...anchor, signature: Buffer.alloc(64, 1).toString('base64url') };
  assert.throws(() => verifySignedEvidenceAnchor(changedSignature, { publicKey: keys.publicKey, now }), /signature_invalid/);
  const changedHash = { ...anchor, anchorHash: '0'.repeat(64) };
  assert.throws(() => verifySignedEvidenceAnchor(changedHash, { publicKey: keys.publicKey, now }), /digest_mismatch/);
  const other = crypto.generateKeyPairSync('ed25519');
  assert.throws(() => verifySignedEvidenceAnchor(anchor, { publicKey: other.publicKey, now }), /key_mismatch/);
});

test('rejects wrong repository, branch, commit, rollback sequence, and predecessor', () => {
  const anchor = signed({ previousAnchorHash: 'b'.repeat(64) });
  assert.throws(() => verifySignedEvidenceAnchor(anchor, { publicKey: keys.publicKey, expectedRepository: 'other/repo', now }), /repository_mismatch/);
  assert.throws(() => verifySignedEvidenceAnchor(anchor, { publicKey: keys.publicKey, expectedBranch: 'main', now }), /branch_mismatch/);
  assert.throws(() => verifySignedEvidenceAnchor(anchor, { publicKey: keys.publicKey, expectedCommitSha: 'c'.repeat(40), now }), /commit_mismatch/);
  assert.throws(() => verifySignedEvidenceAnchor(anchor, { publicKey: keys.publicKey, minimumSequence: 43, now }), /rollback_detected/);
  assert.throws(() => verifySignedEvidenceAnchor(anchor, { publicKey: keys.publicKey, expectedPreviousAnchorHash: null, now }), /predecessor_mismatch/);
});

test('requires caller-held monotonic sequence and predecessor to detect checkpoint rollback', () => {
  const older = signed({ ledgerSequence: 41, previousAnchorHash: null });
  assert.throws(() => verifySignedEvidenceAnchor(older, {
    publicKey: keys.publicKey, minimumSequence: 42, expectedPreviousAnchorHash: 'd'.repeat(64), now
  }), /rollback_detected/);
});

test('rejects future-dated anchors outside the configured clock skew', () => {
  const future = signed({ issuedAt: '2026-12-28T12:10:00.000Z' });
  assert.throws(() => verifySignedEvidenceAnchor(future, { publicKey: keys.publicKey, now }), /clock_skew/);
});

test('rejects malformed manifests, timestamps, sequences, and non-Ed25519 keys', () => {
  assert.throws(() => signed({ manifest: {} }), /manifest/);
  assert.throws(() => signed({ ledgerSequence: 0 }), /sequence/);
  assert.throws(() => signed({ commitSha: 'bad' }), /commit_sha/);
  assert.throws(() => signed({ issuedAt: 'not-a-date' }), /timestamp/);
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => signed({ privateKey: rsa.privateKey }), /ed25519/);
});
