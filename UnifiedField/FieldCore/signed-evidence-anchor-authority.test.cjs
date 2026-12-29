'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { appendEvidence } = require('./evidence-ledger.cjs');
const { createAnchorManifest } = require('./anchor-manifest.cjs');
const { createSignedEvidenceAnchor } = require('./signed-evidence-anchor.cjs');
const {
  ZERO_HASH,
  createSQLiteCheckpointAuthority,
  verifySignedEvidenceAnchorWithAuthority
} = require('./signed-evidence-anchor-authority.cjs');

const keys = crypto.generateKeyPairSync('ed25519');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-anchor-authority-'));
const ledgerPath = path.join(tempDir, 'evidence.jsonl');
const entry = appendEvidence(ledgerPath, {
  taskId: 'anchor-authority-test', kind: 'checkpoint',
  summary: 'Authority integration test.', actor: 'automated-test',
  observedAt: '2026-12-28T12:00:00.000Z'
});
const manifest = createAnchorManifest({
  entries: [{ artifactId: 'ledger-head', sha256: entry.entryHash }],
  createdAt: '2026-12-28T12:00:00.000Z'
});
const context = {
  publicKey: keys.publicKey, manifest, ledgerPath,
  expectedRepository: 'HeavenzFire/HeavenzFire',
  expectedBranch: 'fix/hive-orchestrator-ready',
  expectedCommitSha: 'a'.repeat(40),
  minimumLedgerSequence: 1,
  now: Date.parse('2026-12-28T12:01:00.000Z')
};
function anchor(previousAnchorHash, overrides = {}) {
  return createSignedEvidenceAnchor({
    manifest, ledgerPath,
    repository: context.expectedRepository,
    branch: context.expectedBranch,
    commitSha: context.expectedCommitSha,
    ledgerSequence: 1,
    ledgerHeadHash: entry.entryHash,
    ledgerHeadArtifactId: 'ledger-head',
    signerId: 'operator-key-01',
    privateKey: keys.privateKey,
    issuedAt: '2026-12-28T12:00:00.000Z',
    previousAnchorHash,
    ...overrides
  });
}
function memoryAuthority() {
  let state = {
    sequence: 0, anchorHash: ZERO_HASH, previousAnchorHash: ZERO_HASH
  };
  return {
    current: () => ({ ...state }),
    advance(request) {
      if (request.expectedSequence !== state.sequence ||
          request.expectedAnchorHash !== state.anchorHash ||
          request.sequence <= state.sequence) {
        throw new Error('checkpoint_conflict');
      }
      state = {
        sequence: request.sequence,
        anchorHash: request.anchorHash,
        previousAnchorHash: request.expectedAnchorHash
      };
      return { ...state };
    }
  };
}
test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('derives genesis predecessor from authority and advances only after signature verification', () => {
  const authority = memoryAuthority();
  const signed = anchor(ZERO_HASH);
  const result = verifySignedEvidenceAnchorWithAuthority(signed, {
    ...context, checkpointAuthority: authority
  });
  assert.equal(result.ok, true);
  assert.equal(result.checkpointSequence, 1);
  assert.equal(result.previousCheckpointHash, ZERO_HASH);
  assert.equal(authority.current().anchorHash, signed.anchorHash);
});

test('rejects replay after authority has advanced', () => {
  const authority = memoryAuthority();
  const signed = anchor(ZERO_HASH);
  verifySignedEvidenceAnchorWithAuthority(signed, {
    ...context, checkpointAuthority: authority
  });
  assert.throws(() => verifySignedEvidenceAnchorWithAuthority(signed, {
    ...context, checkpointAuthority: authority
  }), /rollback_detected|predecessor_mismatch/);
  assert.equal(authority.current().sequence, 1);
});

test('does not advance authority when signature or evidence verification fails', () => {
  const authority = memoryAuthority();
  const signed = anchor(ZERO_HASH);
  const tampered = structuredClone(signed);
  tampered.payload.branch = 'main';
  assert.throws(() => verifySignedEvidenceAnchorWithAuthority(tampered, {
    ...context, checkpointAuthority: authority
  }), /signature_invalid/);
  assert.equal(authority.current().sequence, 0);
});

test('advances a second anchor only when it extends the first ledger checkpoint', () => {
  const authority = memoryAuthority();
  const chainedLedgerPath = path.join(tempDir, 'chained-evidence.jsonl');
  const firstEntry = appendEvidence(chainedLedgerPath, {
    taskId: 'anchor-chain-1', kind: 'checkpoint', summary: 'First chained ledger event.',
    actor: 'automated-test', observedAt: '2026-12-28T12:00:00.000Z'
  });
  const firstManifest = createAnchorManifest({
    entries: [{ artifactId: 'ledger-head', sha256: firstEntry.entryHash }],
    createdAt: '2026-12-28T12:00:00.000Z'
  });
  const first = createSignedEvidenceAnchor({
    manifest: firstManifest, ledgerPath: chainedLedgerPath,
    repository: context.expectedRepository, branch: context.expectedBranch,
    commitSha: context.expectedCommitSha, ledgerSequence: 1,
    ledgerHeadHash: firstEntry.entryHash, ledgerHeadArtifactId: 'ledger-head',
    signerId: 'operator-key-01', privateKey: keys.privateKey,
    issuedAt: '2026-12-28T12:00:00.000Z', previousAnchorHash: ZERO_HASH
  });
  verifySignedEvidenceAnchorWithAuthority(first, {
    ...context, manifest: firstManifest, ledgerPath: chainedLedgerPath,
    checkpointAuthority: authority
  });

  let secondEntry;
  for (let sequence = 2; sequence <= 4; sequence += 1) {
    secondEntry = appendEvidence(chainedLedgerPath, {
      taskId: 'anchor-chain-' + sequence, kind: 'checkpoint',
      summary: 'Chained ledger event ' + sequence + '.',
      actor: 'automated-test',
      observedAt: '2026-12-28T12:00:0' + sequence + '.000Z'
    });
  }
  const secondManifest = createAnchorManifest({
    entries: [{ artifactId: 'ledger-head', sha256: secondEntry.entryHash }],
    createdAt: '2026-12-28T12:00:30.000Z'
  });
  const second = createSignedEvidenceAnchor({
    manifest: secondManifest, ledgerPath: chainedLedgerPath,
    repository: context.expectedRepository, branch: context.expectedBranch,
    commitSha: context.expectedCommitSha, ledgerSequence: 4,
    ledgerHeadHash: secondEntry.entryHash, ledgerHeadArtifactId: 'ledger-head',
    signerId: 'operator-key-01', privateKey: keys.privateKey,
    issuedAt: '2026-12-28T12:00:30.000Z', previousAnchorHash: first.anchorHash
  });
  const result = verifySignedEvidenceAnchorWithAuthority(second, {
    ...context, manifest: secondManifest, ledgerPath: chainedLedgerPath,
    checkpointAuthority: authority
  });
  assert.equal(result.checkpointSequence, 4);
  assert.equal(result.checkpointLedgerSequence, 4);
  assert.equal(result.previousCheckpointHash, first.anchorHash);
});

test('rejects a newly signed anchor that rolls the ledger sequence backward', () => {
  const authority = memoryAuthority();
  const first = anchor(ZERO_HASH);
  verifySignedEvidenceAnchorWithAuthority(first, {
    ...context, checkpointAuthority: authority
  });
  const staleLedgerPosition = anchor(first.anchorHash, {
    issuedAt: '2026-12-28T12:00:30.000Z',
    ledgerSequence: 1
  });
  assert.throws(() => verifySignedEvidenceAnchorWithAuthority(staleLedgerPosition, {
    ...context, checkpointAuthority: authority
  }), /rollback_detected/);
  assert.equal(authority.current().sequence, 1);
});

test('real Python SQLite bridge persists the trusted head across invocations', () => {
  const databasePath = path.join(tempDir, 'trusted-checkpoint.sqlite3');
  const authority = createSQLiteCheckpointAuthority({ databasePath });
  const genesis = authority.current();
  assert.equal(genesis.sequence, 0);
  assert.equal(genesis.anchorHash, ZERO_HASH);
  const saved = authority.advance({
    expectedSequence: 0,
    expectedAnchorHash: ZERO_HASH,
    sequence: 1,
    anchorHash: 'b'.repeat(64),
    repository: context.expectedRepository,
    branch: context.expectedBranch,
    commitSha: context.expectedCommitSha,
    keyId: 'c'.repeat(64),
    recordedAt: '2026-12-28T12:00:00.000Z'
  });
  assert.equal(saved.sequence, 1);
  assert.equal(authority.current().anchorHash, 'b'.repeat(64));
});

test('real SQLite bridge verifies and consumes a signed anchor end-to-end', () => {
  const databasePath = path.join(tempDir, 'end-to-end-authority.sqlite3');
  const authority = createSQLiteCheckpointAuthority({ databasePath });
  const signed = anchor(ZERO_HASH);
  const result = verifySignedEvidenceAnchorWithAuthority(signed, {
    ...context, checkpointAuthority: authority
  });
  assert.equal(result.ok, true);
  assert.equal(result.checkpointSequence, 1);
  assert.equal(authority.current().anchorHash, signed.anchorHash);
  assert.throws(() => verifySignedEvidenceAnchorWithAuthority(signed, {
    ...context, checkpointAuthority: authority
  }), /predecessor_mismatch/);
  assert.equal(authority.current().sequence, 1);
});

test('requires an absolute authority database path and fails closed on missing authority', () => {
  assert.throws(() => createSQLiteCheckpointAuthority({ databasePath: 'relative.sqlite' }), /absolute/);
  assert.throws(() => createSQLiteCheckpointAuthority({
    databasePath: path.resolve(__dirname, '../../inside-repository.sqlite3')
  }), /outside_repository/);
  assert.throws(() => verifySignedEvidenceAnchorWithAuthority(anchor(ZERO_HASH), context), /authority_required/);
});
