'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { canonical, sha256, verifyReceipt } = require('./verify-receipt.cjs');
const pair = crypto.generateKeyPairSync('ed25519');
const commit = 'a'.repeat(40);
const now = Date.parse('2026-12-29T04:00:00.000Z');
const environment = { node: 'v22', platform: 'linux' };
const testGroups = [{ name: 'unit', tests: 12, passed: 12, failed: 0 }];
const gates = [
  { name: 'consensus', status: 'pass', metric: 0.67 },
  { name: 'inferenceThroughput', status: 'pass', metric: 2.4 },
  { name: 'controlCharacters', status: 'pass', metric: 0 },
  { name: 'tests', status: 'pass', metric: { passed: 12, failed: 0 } }
];
function signed(overrides = {}) {
  const envelope = { commitSha: commit, envFingerprint: sha256(environment), testSuiteHash: sha256(testGroups),
    gates: gates.map(g => ({ ...g })), timestamp: new Date(now).toISOString(), runnerId: 'local-test', ...(overrides.envelope || {}) };
  const payload = { environment, testGroups, envelope };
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
  assert.equal(check(signed({ gates: gapGates })).reason, 'gate_gap:inferenceThroughput');
});
test('evidence tampering fails its canonical SHA-256 fingerprint', () => {
  assert.equal(check(signed({ environment: { node: 'tampered' } })).reason, 'environment_fingerprint_mismatch');
});

test('allow-gap verifies signature but never grants production eligibility', () => {
  const gapGates = gates.map(g => ({ ...g }));
  gapGates[1] = { name: 'inferenceThroughput', status: 'gap', metric: null };
  const receipt = signed({ gates: gapGates });
  const result = verifyReceipt(receipt, pair.publicKey, commit, now, { allowGap: true });
  assert.equal(result.ok, true);
  assert.equal(result.productionEligible, false);
  assert.equal(result.reason, 'gate_gap:inferenceThroughput');
});
