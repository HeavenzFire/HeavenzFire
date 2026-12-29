'use strict';

const test = require('node:test');
const after = require('node:test').after;
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { appendEvidence } = require('./evidence-ledger.cjs');
const { createAnchorManifest } = require('./anchor-manifest.cjs');
const { createSignedEvidenceAnchor, verifySignedEvidenceAnchor } = require('./signed-evidence-anchor.cjs');

const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const keys = crypto.generateKeyPairSync('ed25519');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-signed-anchor-'));
const ledgerPath = path.join(tempDir, 'evidence.jsonl');
const ledgerEntry = appendEvidence(ledgerPath, {
  taskId: 'signed-anchor-test', kind: 'checkpoint', summary: 'Test ledger head.',
  actor: 'automated-test', observedAt: '2026-12-28T12:00:00.000Z'
});
const ledgerHeadHash = ledgerEntry.entryHash;
const manifest = createAnchorManifest({
  entries: [{ artifactId: 'ledger-head-current', sha256: ledgerHeadHash }],
  createdAt: '2026-12-28T12:00:00.000Z'
});
const base = {
  manifest, ledgerPath, repository: 'HeavenzFire/HeavenzFire',
  branch: 'fix/hive-orchestrator-ready', commitSha: 'a'.repeat(40),
  ledgerSequence: 1, ledgerHeadHash, ledgerHeadArtifactId: 'ledger-head-current',
  signerId: 'operator-key-01', privateKey: keys.privateKey,
  issuedAt: '2026-12-28T12:00:00.000Z'
};
const now = Date.parse('2026-12-28T12:01:00.000Z');
after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

function signed(overrides = {}) {
  return createSignedEvidenceAnchor({ ...base, ...overrides });
}
function verify(anchor, overrides = {}) {
  return verifySignedEvidenceAnchor(anchor, {
    publicKey: keys.publicKey, manifest, ledgerPath, now,
    expectedRepository: base.repository, expectedBranch: base.branch,
    expectedCommitSha: base.commitSha, minimumSequence: 1,
    expectedPreviousAnchorHash: null, ...overrides
  });
}

test('creates and verifies a branch-, commit-, ledger-, manifest- and signer-bound Ed25519 anchor', () => {
  const anchor = signed();
  const verified = verify(anchor, {
    expectedRepository: base.repository, expectedBranch: base.branch,
    expectedCommitSha: base.commitSha, minimumSequence: 1
  });
  assert.equal(verified.ok, true);
  assert.equal(verified.ledgerSequence, 1);
  assert.equal(verified.ledgerHeadHash, base.ledgerHeadHash);
  assert.equal(verified.ledgerHeadArtifactId, 'ledger-head-current');
  assert.equal(verified.keyId.length, 64);
  assert.equal(verified.ledgerCheck.count, 1);
});

test('rejects a manifest that does not contain the exact signed ledger head artifact', () => {
  assert.throws(() => signed({ ledgerHeadArtifactId: 'missing-ledger-head' }), /does_not_bind_ledger_head/);
  const otherManifest = createAnchorManifest({
    entries: [{ artifactId: 'ledger-head-current', sha256: digest('different-ledger-head') }],
    createdAt: '2026-12-28T12:00:00.000Z'
  });
  const anchor = signed();
  assert.throws(() => verify(anchor, { manifest: otherManifest }), /manifest_digest_mismatch|does_not_bind_ledger_head/);
});

test('rejects a ledger file whose chain or head no longer matches the signed checkpoint', () => {
  const anchor = signed();
  const tamperedPath = path.join(tempDir, 'tampered.jsonl');
  const entry = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  entry.event.summary = 'Changed after signing.';
  fs.writeFileSync(tamperedPath, JSON.stringify(entry) + '\n', 'utf8');
  assert.throws(() => verify(anchor, { ledgerPath: tamperedPath }), /Hash mismatch/);
});

test('rejects payload, signature, anchor digest, and wrong-key tampering', () => {
  const anchor = signed();
  const changedPayload = structuredClone(anchor);
  changedPayload.payload.branch = 'main';
  assert.throws(() => verify(changedPayload), /signature_invalid/);
  const changedSignature = { ...anchor, signature: Buffer.alloc(64, 1).toString('base64url') };
  assert.throws(() => verify(changedSignature), /signature_invalid/);
  const changedHash = { ...anchor, anchorHash: '0'.repeat(64) };
  assert.throws(() => verify(changedHash), /digest_mismatch/);
  const other = crypto.generateKeyPairSync('ed25519');
  assert.throws(() => verify(anchor, { publicKey: other.publicKey }), /key_mismatch/);
});

test('rejects wrong repository, branch, commit, rollback sequence, and predecessor', () => {
  const anchor = signed({ previousAnchorHash: 'b'.repeat(64) });
  assert.throws(() => verify(anchor, { expectedRepository: 'other/repo' }), /repository_mismatch/);
  assert.throws(() => verify(anchor, { expectedBranch: 'main' }), /branch_mismatch/);
  assert.throws(() => verify(anchor, { expectedCommitSha: 'c'.repeat(40) }), /commit_mismatch/);
  assert.throws(() => verify(anchor, { minimumSequence: 2 }), /rollback_detected/);
  assert.throws(() => verify(anchor, { expectedPreviousAnchorHash: null }), /predecessor_mismatch/);
});

test('requires caller-held monotonic sequence and predecessor to detect checkpoint rollback', () => {
  const anchor = signed({ previousAnchorHash: null });
  assert.throws(() => verify(anchor, {
    minimumSequence: 2, expectedPreviousAnchorHash: 'd'.repeat(64)
  }), /rollback_detected/);
});

test('rejects future-dated anchors outside the configured clock skew', () => {
  const future = signed({ issuedAt: '2026-12-28T12:10:00.000Z' });
  assert.throws(() => verify(future), /clock_skew/);
});

test('rejects malformed manifests, timestamps, sequences, and non-Ed25519 keys', () => {
  assert.throws(() => signed({ manifest: {} }), /manifest/);
  assert.throws(() => signed({ ledgerSequence: 0 }), /sequence/);
  assert.throws(() => signed({ commitSha: 'bad' }), /commit_sha/);
  assert.throws(() => signed({ issuedAt: 'not-a-date' }), /timestamp/);
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => signed({ privateKey: rsa.privateKey }), /ed25519/);
});

test('requires an independent trusted rollback floor and exact branch/commit context', () => {
  const anchor = signed();
  assert.throws(() => verifySignedEvidenceAnchor(anchor, {
    publicKey: keys.publicKey, manifest, now
  }), /trust_context_required/);
});

test('rejects each missing trust-context field independently', () => {
  const anchor = signed();
  const trusted = {
    publicKey: keys.publicKey, manifest, ledgerPath, now,
    expectedRepository: base.repository, expectedBranch: base.branch,
    expectedCommitSha: base.commitSha, minimumSequence: 1,
    expectedPreviousAnchorHash: null
  };
  for (const field of Object.keys(trusted)) {
    const incomplete = { ...trusted };
    delete incomplete[field];
    assert.throws(
      () => verifySignedEvidenceAnchor(anchor, incomplete),
      /trust_context_required/,
      field
    );
  }
});

test('rejects invalid rollback floors, commit context, and predecessor hashes', () => {
  const anchor = signed();
  for (const minimumSequence of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN]) {
    assert.throws(
      () => verify(anchor, { minimumSequence }),
      /trust_context_required/,
      String(minimumSequence)
    );
  }
  assert.throws(() => verify(anchor, { expectedCommitSha: 'not-a-commit' }), /expected_commit_invalid/);
  assert.throws(() => verify(anchor, { expectedPreviousAnchorHash: 'not-a-hash' }), /expected_predecessor_invalid/);
});

test('accepts an explicit genesis predecessor and rejects an omitted predecessor floor', () => {
  const genesis = signed({ previousAnchorHash: null });
  assert.equal(verify(genesis, { expectedPreviousAnchorHash: null }).ok, true);
  assert.throws(() => verifySignedEvidenceAnchor(genesis, {
    publicKey: keys.publicKey, manifest, ledgerPath, now,
    expectedRepository: base.repository, expectedBranch: base.branch,
    expectedCommitSha: base.commitSha, minimumSequence: 1
  }), /trust_context_required/);
});
