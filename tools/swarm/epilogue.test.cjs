'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { build, evaluate, sha256 } = require('../../src/core/epilogue.js');

const pair = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  handoffHash: 'b'.repeat(64),
  checkpointHash: 'c'.repeat(64),
  activeDots: 8,
  drainedDots: 8,
  pendingTasks: 0,
  decision: 'shutdown',
  timestamp: '2026-12-29T04:37:00.000Z'
};

function make(overrides = {}) {
  return build({ ...base, ...overrides }, pair.privateKey);
}

test('builds canonical EpilogueRecord v1 identity and verifies Ed25519', () => {
  const record = make();
  assert.equal(record.epilogueId, sha256(base));
  assert.equal(evaluate(record, pair.publicKey).exitCode, 0);
  assert.deepEqual(record, make());
});

test('allows shutdown only after every active Dot is drained and tasks are zero', () => {
  assert.equal(evaluate(make(), pair.publicKey).exitCode, 0);
  assert.equal(evaluate(make({ drainedDots: 7 }), pair.publicKey).exitCode, 1);
  assert.equal(evaluate(make({ pendingTasks: 1 }), pair.publicKey).exitCode, 1);
  assert.equal(evaluate(make({ activeDots: 0, drainedDots: 0 }), pair.publicKey).exitCode, 0);
});

test('holds for an explicit hold decision', () => {
  assert.equal(evaluate(make({ decision: 'hold' }), pair.publicKey).exitCode, 1);
});

test('rejects invalid signatures, tampered payloads, and identity mismatch', () => {
  const record = make();
  assert.equal(evaluate({ ...record, drainedDots: 7 }, pair.publicKey).exitCode, 2);
  assert.equal(evaluate({ ...record, signature: 'not-base64' }, pair.publicKey).exitCode, 2);
  assert.equal(evaluate({ ...record, epilogueId: 'd'.repeat(64) }, pair.publicKey).exitCode, 2);
});

test('rejects malformed hashes, counts, decision, and timestamp', () => {
  const badHandoff = make(); badHandoff.handoffHash = 'bad';
  const badCheckpoint = make(); badCheckpoint.checkpointHash = 'bad';
  const negativeActive = make(); negativeActive.activeDots = -1;
  const overDrained = make(); overDrained.drainedDots = 9;
  const negativePending = make(); negativePending.pendingTasks = -1;
  assert.equal(evaluate(badHandoff, pair.publicKey).exitCode, 2);
  assert.equal(evaluate(badCheckpoint, pair.publicKey).exitCode, 2);
  assert.equal(evaluate(negativeActive, pair.publicKey).exitCode, 2);
  assert.equal(evaluate(overDrained, pair.publicKey).exitCode, 2);
  assert.equal(evaluate(negativePending, pair.publicKey).exitCode, 2);
  assert.throws(() => make({ decision: 'maybe' }), /epilogue_record_invalid/);
  assert.throws(() => make({ timestamp: 'not-a-date' }), /epilogue_record_invalid/);
});

test('rejects commit mismatch and non-Ed25519 signing keys', () => {
  assert.equal(evaluate(make(), pair.publicKey, {
    expectedCommitSha: 'd'.repeat(40)
  }).exitCode, 2);
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => build(base, rsa.privateKey), /private_key_must_be_ed25519/);
});

test('rejects unknown fields', () => {
  assert.equal(evaluate({ ...make(), extra: true }, pair.publicKey).exitCode, 2);
});
