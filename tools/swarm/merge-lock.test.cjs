'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { VERSION, canonicalPayload, evaluate, sign } = require('../../src/core/merge-lock.js');

const keys = crypto.generateKeyPairSync('ed25519');
const NOW = '2026-12-29T10:00:00.000Z';
const base = {
  version: VERSION,
  lockId: 'merge-lock-test-001',
  prNumber: 584,
  baseSha: 'a'.repeat(64),
  headSha: 'b'.repeat(64),
  ownerDotId: 'dot-gemini-01',
  expiresAt: '2026-12-29T10:05:00.000Z',
  conflictFiles: [],
  decision: 'acquire',
  timestamp: NOW
};

function signed(overrides = {}) {
  const value = { ...base, ...overrides };
  value.signature = sign(value, keys.privateKey);
  return value;
}

const options = { publicKey: keys.publicKey, now: NOW };

test('canonical payload is stable and excludes signature', () => {
  const value = signed();
  const first = canonicalPayload(value).toString('utf8');
  value.signature = 'different';
  assert.equal(canonicalPayload(value).toString('utf8'), first);
  assert.match(first, /^\{"version":"MergeLock v1"/);
});

test('acquires a signed, conflict-free, unexpired lock', () => {
  const result = evaluate(signed(), options);
  assert.equal(result.exitCode, 0);
  assert.equal(result.decision, 'acquire');
  assert.equal(result.signatureValid, true);
});

test('holds when conflict preflight reports files', () => {
  const result = evaluate(signed({ conflictFiles: ['src/core/a.js', 'tools/b.cjs'] }), options);
  assert.equal(result.exitCode, 1);
  assert.equal(result.decision, 'hold');
  assert.match(result.reason, /conflicts present/);
});

test('holds when the lock is expired', () => {
  const result = evaluate(signed({ expiresAt: '2026-12-29T09:59:59.000Z' }), options);
  assert.equal(result.exitCode, 1);
  assert.match(result.reason, /expired/);
});

test('holds when expiry equals current time', () => {
  const result = evaluate(signed({ expiresAt: NOW }), options);
  assert.equal(result.exitCode, 1);
});

test('holds when the signature is invalid', () => {
  const value = signed();
  value.signature = Buffer.alloc(64).toString('base64');
  const result = evaluate(value, options);
  assert.equal(result.exitCode, 1);
  assert.equal(result.signatureValid, false);
});

test('holds when a canonical field is tampered after signing', () => {
  const value = signed();
  value.ownerDotId = 'dot-tampered';
  const result = evaluate(value, options);
  assert.equal(result.exitCode, 1);
  assert.equal(result.signatureValid, false);
});

test('holds when the signed decision is hold', () => {
  const result = evaluate(signed({ decision: 'hold' }), options);
  assert.equal(result.exitCode, 1);
});

test('invalid schema returns exit code 2', () => {
  const result = evaluate(signed({ prNumber: 0 }), options);
  assert.equal(result.exitCode, 2);
  assert.equal(result.decision, 'invalid');
});

test('invalid conflict path returns exit code 2', () => {
  const result = evaluate(signed({ conflictFiles: [''] }), options);
  assert.equal(result.exitCode, 2);
});

test('invalid evaluation clock returns exit code 2', () => {
  const result = evaluate(signed(), { publicKey: keys.publicKey, now: 'not-a-date' });
  assert.equal(result.exitCode, 2);
});
