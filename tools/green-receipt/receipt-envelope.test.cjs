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
    swarmLifecycleStatus: 'PASS', swarmLifecycleMetric: { completedAgents: 10000, uniqueAgents: 10000, waves: 6, shards: 120, launchCompleted: 10000, launchUniqueReceipts: 10000, launchVerifiedReceipts: 10000, killCount: 128, recoveries: 128, launchReceiptSha256: 'c'.repeat(64), cascadeProofSha256: 'd'.repeat(64) },
    controlCharacters: 0, testsPassed: 8, testsFailed: 0, macosEvidence:{status:'PASS',headSha:overrides.testedHead||commit,runId:123,node22:'PASS',node24:'PASS'}, testedHead:overrides.testedHead||commit, hostedInferenceStatus:'PASS', productionEligibleClaim:true, ...overrides
  });
}

test('ReceiptEnvelope v1 is canonical, hashed, and eligible inside 24 hours', () => {
  const envelope = make();
  const result = verifyReceiptEnvelope(envelope, {
    expectedCommitSha: commit, environment, testGroups,
    now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true, productionEligibleClaim:true, hostedInferenceStatus:'PASS'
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

test('local production eligibility is independent of hosted GAP and macOS is exact-head mandatory',()=>{
 const envelope=make({hostedInferenceStatus:'GAP'});
 assert.equal(envelope.localEligible,true);assert.equal(envelope.hostedEligible,false);assert.equal(envelope.productionEligible,true);
 const verified=verifyReceiptEnvelope(envelope,{expectedCommitSha:commit,environment,testGroups,now:Date.parse('2026-12-29T05:00:00.000Z'),signatureVerified:true,productionEligibleClaim:true,hostedInferenceStatus:'GAP'});
 assert.equal(verified.valid,true);assert.equal(verified.offlineEligible,true);
 const tampered={...envelope,productionEligible:false};
 const rejected=verifyReceiptEnvelope(tampered,{expectedCommitSha:commit,environment,testGroups,now:Date.parse('2026-12-29T05:00:00.000Z'),signatureVerified:true,productionEligibleClaim:true,hostedInferenceStatus:'GAP'});
 assert.ok(rejected.reasons.includes('production_eligibility_claim_mismatch'));
 const macosGap=make({macosEvidence:{status:'PASS',headSha:commit,runId:123,node22:'PASS',node24:'GAP'}});
 assert.equal(macosGap.gates.find(g=>g.name==='macos').status,'fail');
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
  const gap = make({ inferenceThroughput: 0, hostedInferenceStatus:'GAP' });
  const throughputGate = gap.gates.find(g => g.name === 'inferenceThroughput');
  assert.deepEqual({ status: throughputGate.status, metric: throughputGate.metric }, { status: 'gap', metric: null });
  const gapResult = verifyReceiptEnvelope(gap, { now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true, productionEligibleClaim: true, hostedInferenceStatus: 'GAP' });
  assert.equal(gapResult.valid, true);
  assert.equal(gapResult.offlineEligible, false);
  assert.ok(gapResult.reasons.includes('gate_gap:inferenceThroughput'));
  const swarmGap = make({ swarmLifecycleStatus: 'GAP', swarmLifecycleMetric: null });
  const swarmGapResult = verifyReceiptEnvelope(swarmGap, { now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true, productionEligibleClaim: true, hostedInferenceStatus: 'PASS' });
  assert.equal(swarmGapResult.valid, true);
  assert.equal(swarmGapResult.offlineEligible, false);
  assert.ok(swarmGapResult.reasons.includes('gate_gap:swarmLifecycle'));
  assert.ok(verifyReceiptEnvelope(envelope, { now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: false }).reasons.includes('signature_not_verified'));
});

test('exact-entrypoint lifecycle requires 128 workers, 10000 exactly-once dots, positive kill/recovery and signed digests', () => {
  const metric = {
    source: 'exact-entrypoint-kill-restart', completedDots: 10000, uniqueDots: 10000,
    launchWorkers: 128, launchDots: 10000, launchCompleted: 10000,
    launchUniqueReceipts: 10000, launchVerifiedReceipts: 10000,
    killCount: 8, recoveries: 8,
    launchReceiptSha256: 'e'.repeat(64), restartProofSha256: 'f'.repeat(64)
  };
  const exact = make({ swarmLifecycleMetric: metric });
  assert.equal(exact.gates.find(g => g.name === 'swarmLifecycle').status, 'pass');
  assert.equal(verifyReceiptEnvelope(exact, { now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true, productionEligibleClaim: true, hostedInferenceStatus: 'PASS' }).offlineEligible, true);
  for (const field of ['killCount', 'recoveries']) {
    const invalid = { ...metric, [field]: 0 };
    assert.equal(make({ swarmLifecycleMetric: invalid }).gates.find(g => g.name === 'swarmLifecycle').status, 'fail');
  }
});

test('control characters and empty test runs cannot pass', () => {
  assert.equal(verifyReceiptEnvelope(make({ controlCharacters: 1 }), { now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true }).offlineEligible, false);
  assert.equal(verifyReceiptEnvelope(make({ testsPassed: 0 }), { now: Date.parse('2026-12-29T05:00:00.000Z'), signatureVerified: true }).offlineEligible, false);
});
