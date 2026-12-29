'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  canonical, sha256, signIndex, evaluate, HASH_FIELDS, MAX_RECEIPT_AGE_MS
} = require('../../src/core/cutover-index.js');

const pair = crypto.generateKeyPairSync('ed25519');
const now = Date.parse('2026-12-29T04:30:00.000Z');
const evidence = {
  receiptTimestamp: new Date(now - 1000).toISOString(),
  driftScore: 0.02,
  quorumHealth: 0.90
};
const base = {
  version: 1,
  indexId: 'cutover-test-1',
  commitSha: 'a'.repeat(40),
  receiptHash: 'b'.repeat(64),
  checkpointHash: 'c'.repeat(64),
  correlatorHash: 'd'.repeat(64),
  quorumHash: 'e'.repeat(64),
  driftHash: 'f'.repeat(64),
  readinessScore: 0.95,
  decision: 'ready',
  timestamp: new Date(now).toISOString()
};

function make(overrides = {}) {
  return signIndex({ ...base, ...overrides }, pair.privateKey);
}

function run(index, options = {}) {
  return evaluate(index, {
    publicKey: pair.publicKey,
    ...evidence,
    now,
    ...options
  });
}

test('canonical JSON sorts keys and SHA-256 is stable', () => {
  assert.equal(canonical({ z: 1, a: 2 }), '{"a":2,"z":1}');
  assert.equal(sha256({ a: 1 }), sha256({ a: 1 }));
  assert.match(sha256({ a: 1 }), /^[a-f0-9]{64}$/);
});

test('signed complete index passes all cutover gates', () => {
  const outcome = run(make());
  assert.equal(outcome.decision, 'ready');
  assert.equal(outcome.exitCode, 0);
  assert.match(outcome.indexHash, /^[a-f0-9]{64}$/);
});

test('every required evidence hash is mandatory', () => {
  for (const field of HASH_FIELDS) {
    const index = { ...base, [field]: '' };
    assert.equal(run(signIndex(index, pair.privateKey)).exitCode, 2, field);
  }
});

test('readiness score below 0.90 holds cutover', () => {
  const outcome = run(make({ readinessScore: 0.899, decision: 'hold' }));
  assert.equal(outcome.decision, 'hold');
  assert.equal(outcome.exitCode, 1);
  assert.equal(outcome.reason, 'readiness_score_below_minimum');
});

test('drift above 0.05 holds cutover', () => {
  assert.equal(run(make(), { driftScore: 0.051 }).exitCode, 1);
});

test('quorum below 0.67 holds cutover', () => {
  assert.equal(run(make(), { quorumHealth: 0.669 }).exitCode, 1);
});

test('receipt must be strictly younger than 24 hours', () => {
  const fresh = new Date(now - MAX_RECEIPT_AGE_MS + 1).toISOString();
  const expired = new Date(now - MAX_RECEIPT_AGE_MS).toISOString();
  assert.equal(run(make(), { receiptTimestamp: fresh }).exitCode, 0);
  assert.equal(run(make(), { receiptTimestamp: expired }).exitCode, 1);
});

test('future receipt timestamps are invalid', () => {
  assert.equal(run(make(), { receiptTimestamp: new Date(now + 1).toISOString() }).exitCode, 2);
});

test('tampered payload and invalid Ed25519 signature are rejected', () => {
  const tampered = make();
  tampered.readinessScore = 1;
  assert.equal(run(tampered).reason, 'signature_invalid');
  const invalid = make();
  invalid.signature = Buffer.alloc(64, 7).toString('base64');
  assert.equal(run(invalid).exitCode, 2);
});

test('wrong signing key is rejected', () => {
  const other = crypto.generateKeyPairSync('ed25519');
  assert.equal(run(make(), { publicKey: other.publicKey }).exitCode, 2);
});

test('declared decision must agree with computed readiness', () => {
  const held = make({ decision: 'hold' });
  assert.equal(run(held).reason, 'decision_mismatch');
});

test('malformed index and evidence are invalid', () => {
  assert.equal(run(null).exitCode, 2);
  assert.equal(run(make(), { driftScore: NaN }).exitCode, 2);
  assert.equal(run(make(), { receiptTimestamp: 'not-a-date' }).exitCode, 2);
});
