'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createReceiptEnvelope, verifyReceiptEnvelope } = require('./receipt-envelope.cjs');

const commit = 'a'.repeat(40);
const environment = { node: 'v22.0.0', platform: 'linux', arch: 'x64' };
const testGroups = [{ name: 'unit', files: ['unit.test.cjs'], tests: 8, passed: 8, failed: 0 }];
function make(overrides = {}) {
  return createReceiptEnvelope({
    commitSha: commit, environment, testGroups,
    timestamp: '2026-12-29T04:00:00.000Z', runnerId: 'local-node',
    consensusRatio: 0.75, inferenceThroughput: 1.25,
    swarmLifecycleStatus: 'PASS', swarmLifecycleMetric: { workers:128,dots:10000,dotsPerSecond:874.2,completed:10000,uniqueReceipts:10000,verifiedReceipts:10000,exactlyOnce:true,killSignal:'SIGKILL',restartExitCode:0,sameStateNamespace:true,launchRunId:52693308841,localRunId:52693308833,forkedRunId:52693308690,quorumRunId:52693308711,launchArtifactSha256:'c'.repeat(64),localArtifactSha256:'d'.repeat(64),forkedArtifactSha256:'e'.repeat(64),sourceCommitSha:'f'.repeat(40),testedCommit:'a'.repeat(40) },
    controlCharacters: 0, testsPassed: 8, testsFailed: 0, ...overrides
  });
}

test('ReceiptEnvelope v1 is canonical, hashed, and eligible inside 24 hours', () => {
  const envelope = make();
  const result = verifyReceiptEnvelope(envelope, {
    expectedCommitSha: commit, environment, testGroups,
    now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true
  });
  assert.equal(result.valid, true);
  assert.equal(result.offlineEligible, true);
  assert.match(envelope.envFingerprint, /^[a-f0-9]{64}$/);
  assert.match(envelope.testSuiteHash, /^[a-f0-9]{64}$/);
});

test('tampered fingerprints and test suite hashes reject', () => {
  const envelope = { ...make(), envFingerprint: '0'.repeat(64) };
  const result = verifyReceiptEnvelope(envelope, { expectedCommitSha: commit, environment, testGroups, now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true });
  assert.equal(result.offlineEligible, false);
  assert.ok(result.reasons.includes('environment_fingerprint_mismatch'));
  const alteredSuite = [{ ...testGroups[0], passed: 7 }];
  const suiteResult = verifyReceiptEnvelope(make(), { expectedCommitSha: commit, environment, testGroups: alteredSuite, now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true });
  assert.ok(suiteResult.reasons.includes('test_suite_hash_mismatch'));
});

test('expired, future, and wrong-commit receipts reject', () => {
  const envelope = make();
  assert.ok(verifyReceiptEnvelope(envelope, { expectedCommitSha: commit, now: Date.parse('2026-12-30T04:00:00.000Z'), signatureVerified: true }).reasons.includes('receipt_expired'));
  assert.ok(verifyReceiptEnvelope(envelope, { expectedCommitSha: 'b'.repeat(40), now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true }).reasons.includes('commit_mismatch'));
  assert.ok(verifyReceiptEnvelope(envelope, { expectedCommitSha: commit, now: Date.parse('2026-12-28T05:00:00.000Z'), signatureVerified: true }).reasons.includes('timestamp_in_future'));
});

test('missing gate, failing metrics, and unverified signature reject', () => {
  const envelope = make();
  const missing = { ...envelope, gates: envelope.gates.slice(1) };
  assert.ok(verifyReceiptEnvelope(missing, { now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true }).reasons.includes('required_gate_missing_or_duplicate'));
  const gap = make({ inferenceThroughput: 0 });
  const throughputGate = gap.gates.find(g => g.name === 'inferenceThroughput');
  assert.deepEqual({ status: throughputGate.status, metric: throughputGate.metric }, { status: 'gap', metric: null });
  const gapResult = verifyReceiptEnvelope(gap, { now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true });
  assert.equal(gapResult.valid, true);
  assert.equal(gapResult.offlineEligible, false);
  assert.ok(gapResult.reasons.includes('gate_gap:inferenceThroughput'));
  const swarmGap = make({ swarmLifecycleStatus: 'GAP', swarmLifecycleMetric: null });
  const swarmGapResult = verifyReceiptEnvelope(swarmGap, { now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true });
  assert.equal(swarmGapResult.valid, true);
  assert.equal(swarmGapResult.offlineEligible, false);
  assert.ok(swarmGapResult.reasons.includes('gate_gap:swarmLifecycle'));
  assert.ok(verifyReceiptEnvelope(envelope, { now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: false }).reasons.includes('signature_not_verified'));
});

test('control characters and empty test runs cannot pass', () => {
  assert.equal(verifyReceiptEnvelope(make({ controlCharacters: 1 }), { now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true }).offlineEligible, false);
  assert.equal(verifyReceiptEnvelope(make({ testsPassed: 0 }), { now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true }).offlineEligible, false);
});
