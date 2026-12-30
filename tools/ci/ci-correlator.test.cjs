'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { canonical, sha256, signManifest, evaluate } = require('../../src/core/ci-correlator.js');
const { createCheckpoint, GENESIS } = require('../../services/swarm-checkpoint/checkpoint.js');

const now = Date.parse('2026-12-29T04:15:00.000Z');
const commit = 'a'.repeat(40);
const parentHash = GENESIS;
const manifestKeys = crypto.generateKeyPairSync('ed25519');
const receiptKeys = crypto.generateKeyPairSync('ed25519');
const checkpointKeys = crypto.generateKeyPairSync('ed25519');
const environment = { node: 'v22', platform: 'linux' };
const testGroups = [{ name: 'unit', tests: 2, passed: 2, failed: 0 }];
const macosEvidence = { status: 'PASS', headSha: commit, runId: 1, node22: 'PASS', node24: 'PASS' };
const gates = [
  { name: 'consensus', status: 'pass', metric: 0.67 },
  { name: 'inferenceThroughput', status: 'pass', metric: 1.5 },
  { name: 'swarmLifecycle', status: 'pass', metric: { source: 'exact-entrypoint-kill-restart', completedDots: 10000, uniqueDots: 10000, launchWorkers: 128, launchDots: 10000, launchCompleted: 10000, launchUniqueReceipts: 10000, launchVerifiedReceipts: 10000, killCount: 8, recoveries: 8, launchReceiptSha256: 'e'.repeat(64), restartProofSha256: 'f'.repeat(64) } },
  { name: 'controlCharacters', status: 'pass', metric: 0 },
  { name: 'tests', status: 'pass', metric: { passed: 2, failed: 0 } },
  { name: 'macos', status: 'pass', metric: macosEvidence }
];

function makeReceipt(timestamp = new Date(now - 1000).toISOString()) {
  const envelope = { commitSha: commit, testedHead: commit, macosEvidence, localEligible: false, hostedEligible: true, productionEligible: false,
    envFingerprint: sha256(environment), testSuiteHash: sha256(testGroups), gates, timestamp, runnerId: 'ci-correlator-test' };
  const payload = { environment, testGroups, envelope, testedHead: commit, macosEvidence, hostedInferenceStatus: 'PASS' };
  return { algorithm: 'Ed25519', payload,
    signature: crypto.sign(null, Buffer.from(canonical(payload)), receiptKeys.privateKey).toString('base64') };
}

function makeCheckpoint() {
  return createCheckpoint({ checkpointId: 'cp-ci-1', parentHash, commitSha: commit, swarmId: 'ci-test',
    activeDots: 2, inferenceCount: 3, timestamp: new Date(now - 1000).toISOString() }, checkpointKeys.privateKey);
}

function fixture({ queueStatus = 'queued', queueAgeMs = 901000, receipt = makeReceipt(), checkpoint = makeCheckpoint(),
  commitSha = commit, decision = queueStatus === 'queued' && queueAgeMs > 900000 ? 'bypass' :
    queueStatus === 'running' && queueAgeMs < 300000 ? 'reject' : 'wait' } = {}) {
  const fields = { manifestId: 'ci-manifest-001', commitSha, ciRunId: 52499296514,
    receiptHash: sha256(receipt), checkpointHash: sha256(checkpoint), queueStatus, decision };
  return { manifest: signManifest(fields, manifestKeys.privateKey), receipt, checkpoint, queueAgeMs };
}

function run(f = fixture(), overrides = {}) {
  return evaluate(f.manifest, { manifestPublicKey: manifestKeys.publicKey, receiptPublicKey: receiptKeys.publicKey,
    checkpointPublicKey: checkpointKeys.publicKey, receipt: f.receipt, checkpoint: f.checkpoint,
    expectedCommit: commit, expectedParentHash: parentHash, queueAgeMs: f.queueAgeMs, now, ...overrides });
}

test('canonical JSON sorts nested keys deterministically', () => {
  assert.equal(canonical({ z: 1, a: { y: 2, b: 3 } }), '{"a":{"b":3,"y":2},"z":1}');
});

test('queued for more than 900 seconds with fresh signed evidence bypasses', () => {
  const result = run();
  assert.equal(result.decision, 'bypass');
  assert.equal(result.exitCode, 0);
});

test('queued at or below 900 seconds waits', () => {
  const f = fixture({ queueAgeMs: 900000 });
  assert.equal(run(f).decision, 'wait');
  assert.equal(run(f).exitCode, 1);
});

test('commit mismatch rejects', () => {
  const f = fixture({ commitSha: 'b'.repeat(40) });
  assert.equal(run(f).reason, 'commit_mismatch');
});

test('invalid manifest signature rejects', () => {
  const f = fixture();
  f.manifest.signature = Buffer.alloc(64, 1).toString('base64');
  assert.equal(run(f).reason, 'manifest_signature_invalid');
});

test('receipt older than 24 hours rejects', () => {
  const receipt = makeReceipt(new Date(now - 24 * 60 * 60 * 1000 - 1).toISOString());
  const f = fixture({ receipt });
  assert.equal(run(f).reason, 'receipt_expired');
});

test('invalid receipt signature rejects', () => {
  const receipt = makeReceipt();
  receipt.signature = Buffer.alloc(64, 2).toString('base64');
  const f = fixture({ receipt });
  assert.equal(run(f).reason, 'signature_invalid');
});

test('checkpoint parent mismatch rejects', () => {
  const checkpoint = createCheckpoint({ checkpointId: 'cp-ci-2', parentHash: 'b'.repeat(64), commitSha: commit,
    swarmId: 'ci-test', activeDots: 2, inferenceCount: 3, timestamp: new Date(now - 1000).toISOString() },
    checkpointKeys.privateKey);
  const f = fixture({ checkpoint });
  assert.equal(run(f).reason, 'checkpoint_parent_mismatch');
});

test('running for less than 300 seconds rejects', () => {
  const f = fixture({ queueStatus: 'running', queueAgeMs: 299999, decision: 'reject' });
  assert.equal(run(f).reason, 'running_too_recent');
});

test('running for at least 300 seconds waits; it never bypasses an active run', () => {
  const f = fixture({ queueStatus: 'running', queueAgeMs: 300000, decision: 'wait' });
  assert.equal(run(f).decision, 'wait');
});

test('checkpoint signature tampering rejects', () => {
  const f = fixture();
  f.checkpoint.signature = Buffer.alloc(64, 3).toString('base64');
  f.manifest = signManifest({ ...f.manifest, receiptHash: sha256(f.receipt), checkpointHash: sha256(f.checkpoint) },
    manifestKeys.privateKey);
  assert.equal(run(f).reason, 'checkpoint_signature_invalid');
});
