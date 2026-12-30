'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { canonical, sha256, verifyReceipt } = require('./verify-receipt.cjs');
const { evaluateLiveInferenceReceipt, canonical: evidenceCanonical, sha256: evidenceSha256 } = require('./inference-evidence.cjs');
const pair = crypto.generateKeyPairSync('ed25519');
const commit = 'a'.repeat(40);
const now = Date.parse('2026-12-29T04:00:00.000Z');
const environment = { node: 'v22', platform: 'linux' };
const testGroups = [{ name: 'unit', tests: 12, passed: 12, failed: 0 }];
const tree = 'b'.repeat(40);
function makeLiveReceipt() { const keys=crypto.generateKeyPairSync('ed25519'); const unsigned={schema:'heavenzfire.live-inference-throughput.v1',status:'PASS',generatedAt:new Date(now).toISOString(),engine:'ollama',source:'local-engine',modelId:'qwen2.5:0.5b',liveInferenceCount:1,suppliedResultCount:0,latencyMs:10000,tokenCount:24,tokensPerSecond:2.4,inputSha256:'c'.repeat(64),outputSha256:'d'.repeat(64),reason:null,modelPulls:0,externalNetworkCalls:0,spendUsd:0,policy:'loopback-only runtime; already-running loopback runtime; no model pulls; no remote provider calls',runtimeEndpoint:'http://127.0.0.1:11434',sourceCommitSha:commit,sourceTreeSha:tree}; const signature=crypto.sign(null,Buffer.from(evidenceCanonical(unsigned)),keys.privateKey).toString('base64'); return {...unsigned,signing:{algorithm:'Ed25519',publicKey:keys.publicKey.export({type:'spki',format:'pem'}).toString(),signature,verified:true}}; }
function makeGapReceipt() { const keys=crypto.generateKeyPairSync('ed25519'); const unsigned={schema:'heavenzfire.live-inference-throughput.v1',status:'GAP',generatedAt:new Date(now).toISOString(),engine:'ollama',runtimeEndpoint:'http://127.0.0.1:11434',source:'none',modelId:null,liveInferenceCount:0,suppliedResultCount:0,latencyMs:null,tokenCount:0,tokensPerSecond:null,inputSha256:null,outputSha256:null,reason:'ollama_model_not_installed',modelPulls:0,externalNetworkCalls:0,spendUsd:0,policy:'loopback-only runtime; no model pulls; no remote provider calls',sourceCommitSha:commit,sourceTreeSha:tree}; const signature=crypto.sign(null,Buffer.from(evidenceCanonical(unsigned)),keys.privateKey).toString('base64'); return {...unsigned,signing:{algorithm:'Ed25519',publicKey:keys.publicKey.export({type:'spki',format:'pem'}).toString(),signature,verified:true}}; }
const inferenceEvidence = evaluateLiveInferenceReceipt(makeLiveReceipt(),commit,tree);
if (inferenceEvidence.status !== 'PASS') throw new Error('test_live_receipt_invalid:' + JSON.stringify(inferenceEvidence.errors));
const gates = [
  { name: 'consensus', status: 'pass', metric: 0.67 },
  { name: 'inferenceThroughput', status: 'pass', metric: 2.4 },
  { name: 'controlCharacters', status: 'pass', metric: 0 },
  { name: 'tests', status: 'pass', metric: { passed: 12, failed: 0 } }
];
function signed(overrides = {}) {
  const envelope = { commitSha: commit, envFingerprint: sha256(environment), testSuiteHash: sha256(testGroups),
    gates: gates.map(g => ({ ...g })), timestamp: new Date(now).toISOString(), runnerId: 'local-test', ...(overrides.envelope || {}) };
  const payload = { schema: 'heavenzfire.local-green-receipt.v1', commit, tree, environment, testGroups, inferenceEvidence: overrides.inferenceEvidence || inferenceEvidence, envelope };
  if (overrides.environment) payload.environment = overrides.environment;
  if (overrides.testGroups) payload.testGroups = overrides.testGroups;
  if (overrides.gates) payload.envelope.gates = overrides.gates;
  if (overrides.timestamp) payload.envelope.timestamp = overrides.timestamp;
  return { algorithm: 'Ed25519', payload, signature: crypto.sign(null, Buffer.from(canonical(payload)), pair.privateKey).toString('base64') };
}
const check = (receipt, expected = commit, clock = now) => verifyReceipt(receipt, pair.publicKey, expected, clock);
test('canonical JSON recursively sorts object keys and SHA-256 binds evidence', () => {
  assert.equal(canonical({ z: 1, a: { y: 2, b: 3 } }), '{"a":{"b":3,"y":2},"z":1}');
  assert.equal(check(signed()).ok, true);
});
test('tampered metric is rejected by Ed25519 signature verification', () => {
  const receipt = signed(); receipt.payload.envelope.gates[1].metric = 99;
  assert.equal(check(receipt).reason, 'signature_invalid');
});
test('25-hour-old receipt is expired', () =>
  assert.equal(check(signed(), commit, now + 25 * 60 * 60 * 1000).reason, 'receipt_expired_or_future'));
test('wrong current commit is rejected', () =>
  assert.equal(check(signed(), 'd'.repeat(40)).reason, 'commit_mismatch'));
test('consensus threshold rejects 0.66 and accepts 0.67', () => {
  const low = gates.map(g => ({ ...g })); low[0].metric = 0.66;
  assert.equal(check(signed({ gates: low })).reason, 'gate_failed:consensus');
  assert.equal(check(signed()).ok, true);
});
test('missing required gate is rejected', () =>
  assert.equal(check(signed({ gates: gates.slice(1) })).reason, 'missing_or_extra_gate'));
test('zero live throughput is an explicit GAP, never a numeric PASS', () => {
  const gapGates = gates.map(g => ({ ...g }));
  gapGates[1] = { name: 'inferenceThroughput', status: 'gap', metric: null };
  const blockedEvidence = evaluateLiveInferenceReceipt(makeGapReceipt(), commit, tree);
  assert.equal(blockedEvidence.status, 'BLOCKED');
  const verified = check(signed({ gates: gapGates, inferenceEvidence: blockedEvidence }));
  assert.equal(verified.ok, true);
  assert.equal(verified.readiness, 'HOLD');
  assert.equal(verified.offlineEligible, false);
  assert.equal(verified.reason, 'gate_gap:inferenceThroughput');
});
test('evidence tampering fails its canonical SHA-256 fingerprint', () => {
  assert.equal(check(signed({ environment: { node: 'tampered' } })).reason, 'environment_fingerprint_mismatch');
});

test('signed local receipt rejects a tampered live-inference evidence digest',()=>{const r=signed();r.payload.inferenceEvidence.liveReceiptSha256='0'.repeat(64);r.signature=crypto.sign(null,Buffer.from(canonical(r.payload)),pair.privateKey).toString('base64');assert.equal(check(r).reason,'inference_evidence_invalid');});
