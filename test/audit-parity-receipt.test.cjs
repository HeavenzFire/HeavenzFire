'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { build, verify, THRESHOLD } = require('../src/core/audit-receipt.js');

const pair = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  indexHash: 'b'.repeat(64),
  parityScore: 0.95,
  decision: 'ok',
  timestamp: '2026-12-29T00:00:00.000Z'
};

test('builds canonical SHA-256 identity and a verifiable Ed25519 receipt', () => {
  const receipt = build(base, pair.privateKey);
  assert.match(receipt.receiptId, /^[a-f0-9]{64}$/);
  assert.equal(verify(receipt, { publicKey: pair.publicKey }).exitCode, 0);
  assert.equal(verify(receipt, { publicKey: pair.publicKey }).reason, 'audit_parity_receipt_verified');
});

test('accepts the exact parity threshold', () => {
  const receipt = build({ ...base, parityScore: THRESHOLD }, pair.privateKey);
  assert.equal(verify(receipt, { publicKey: pair.publicKey }).exitCode, 0);
});

test('holds a correctly signed receipt below the parity threshold', () => {
  const receipt = build({ ...base, parityScore: 0.899, decision: 'hold' }, pair.privateKey);
  const result = verify(receipt, { publicKey: pair.publicKey });
  assert.equal(result.exitCode, 1);
  assert.equal(result.decision, 'hold');
});

test('rejects a missing index hash as invalid', () => {
  assert.throws(() => build({ ...base, indexHash: '' }, pair.privateKey), /metadata_invalid/);
  const receipt = build(base, pair.privateKey);
  delete receipt.indexHash;
  assert.equal(verify(receipt, { publicKey: pair.publicKey }).exitCode, 2);
});

test('rejects malformed score, schema, identity tampering and invalid signature', () => {
  assert.throws(() => build({ ...base, parityScore: 1.01 }, pair.privateKey), /metadata_invalid/);
  const receipt = build(base, pair.privateKey);
  assert.equal(verify({ ...receipt, parityScore: 0.5 }, { publicKey: pair.publicKey }).exitCode, 2);
  assert.equal(verify({ ...receipt, signature: 'not-a-signature' }, { publicKey: pair.publicKey }).exitCode, 2);
  assert.equal(verify(receipt, { publicKey: crypto.generateKeyPairSync('ed25519').publicKey }).exitCode, 2);
  assert.equal(verify(null, { publicKey: pair.publicKey }).exitCode, 2);
});
