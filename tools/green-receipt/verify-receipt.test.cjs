'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { canonical, verifyReceipt } = require('./verify-receipt.cjs');
const pair = crypto.generateKeyPairSync('ed25519');
const commit = 'a'.repeat(40);
const now = Date.parse('2026-12-29T04:00:00.000Z');
const gates = [
  { name: 'consensus', status: 'pass', metric: 0.67 },
  { name: 'inferenceThroughput', status: 'pass', metric: 2.4 },
  { name: 'controlCharacters', status: 'pass', metric: 0 },
  { name: 'tests', status: 'pass', metric: { passed: 12, failed: 0 } }
];
function signed(overrides = {}) {
  const payload = { commitSha: commit, envFingerprint: 'b'.repeat(64), testSuiteHash: 'c'.repeat(64),
    gates: gates.map(g => ({ ...g })), timestamp: new Date(now).toISOString(), runnerId: 'local-test', ...overrides };
  return { algorithm: 'Ed25519', payload,
    signature: crypto.sign(null, Buffer.from(canonical(payload)), pair.privateKey).toString('base64') };
}
const check = (receipt, expected = commit, clock = now) => verifyReceipt(receipt, pair.publicKey, expected, clock);
test('canonical JSON recursively sorts object keys', () => {
  assert.equal(canonical({ z: 1, a: { y: 2, b: 3 } }), '{"a":{"b":3,"y":2},"z":1}');
});
test('valid Ed25519 receipt verifies', () => assert.equal(check(signed()).ok, true));
test('tampered metric is rejected by signature verification', () => {
  const receipt = signed(); receipt.payload.gates[1].metric = 99;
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
test('missing required gate is rejected', () => {
  assert.equal(check(signed({ gates: gates.slice(1) })).reason, 'missing_or_extra_gate');
});
test('future receipt and malformed commit are rejected', () => {
  assert.equal(check(signed({ timestamp: new Date(now + 1000).toISOString() })).reason, 'receipt_expired_or_future');
  assert.equal(check(signed(), 'bad').reason, 'commit_mismatch');
});
