'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { VERSION, canonicalPayload, evaluate, signPacket } = require('../../src/core/signoff-packet.js');

const keys = crypto.generateKeyPairSync('ed25519');
const NOW = '2026-12-29T10:50:00.000Z';
const base = {
  packetId: 'signoff-test-001',
  commitSha: 'a'.repeat(40),
  mergeLockHash: 'b'.repeat(64),
  cutoverHash: 'c'.repeat(64),
  releasePackHash: 'd'.repeat(64),
  testsPassed: 11,
  testsFailed: 0,
  ciStatus: 'queued',
  decision: 'signoff',
  timestamp: NOW
};
const options = { publicKey: keys.publicKey };

function signed(overrides = {}) {
  return signPacket({ ...base, ...overrides }, keys.privateKey);
}

test('canonical payload includes version and excludes signature', () => {
  const packet = signed();
  const first = canonicalPayload(packet).toString('utf8');
  packet.signature = 'different';
  assert.equal(canonicalPayload(packet).toString('utf8'), first);
  assert.match(first, /^\{"version":"SignoffPacket v1"/);
  assert.equal(VERSION, 'SignoffPacket v1');
});

test('signs off with valid evidence while CI is honestly queued', () => {
  const outcome = evaluate(signed(), options);
  assert.equal(outcome.decision, 'signoff');
  assert.equal(outcome.exitCode, 0);
  assert.equal(outcome.ciStatus, 'queued');
  assert.equal(outcome.ciGreen, false);
});

test('signs off with successful CI', () => {
  const outcome = evaluate(signed({ ciStatus: 'success' }), options);
  assert.equal(outcome.exitCode, 0);
  assert.equal(outcome.ciGreen, true);
});

test('holds when one or more tests failed', () => {
  const outcome = evaluate(signed({ testsFailed: 1 }), options);
  assert.equal(outcome.decision, 'hold');
  assert.equal(outcome.exitCode, 1);
});

test('holds when no tests passed', () => {
  const outcome = evaluate(signed({ testsPassed: 0 }), options);
  assert.equal(outcome.decision, 'hold');
  assert.equal(outcome.exitCode, 1);
});

test('rejects missing evidence hashes as invalid', () => {
  const packet = signed();
  delete packet.releasePackHash;
  const outcome = evaluate(packet, options);
  assert.equal(outcome.decision, 'invalid');
  assert.equal(outcome.exitCode, 2);
});

test('rejects an invalid signature', () => {
  const packet = signed();
  packet.signature = Buffer.alloc(64).toString('base64');
  const outcome = evaluate(packet, options);
  assert.equal(outcome.decision, 'invalid');
  assert.equal(outcome.reason, 'signature_invalid');
});

test('rejects tampered signed evidence', () => {
  const packet = signed();
  packet.cutoverHash = 'e'.repeat(64);
  const outcome = evaluate(packet, options);
  assert.equal(outcome.decision, 'invalid');
});

test('holds when CI is failed even if test counters are zero-failure', () => {
  const outcome = evaluate(signed({ ciStatus: 'failure' }), options);
  assert.equal(outcome.decision, 'hold');
  assert.equal(outcome.exitCode, 1);
});

test('holds when the signed packet decision is hold', () => {
  const outcome = evaluate(signed({ decision: 'hold' }), options);
  assert.equal(outcome.decision, 'hold');
  assert.equal(outcome.exitCode, 1);
});

test('rejects malformed counts and CI states', () => {
  assert.equal(evaluate(signed({ testsPassed: -1 }), options).exitCode, 2);
  assert.equal(evaluate(signed({ ciStatus: 'green-ish' }), options).exitCode, 2);
});
