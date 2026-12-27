'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createSignedCheckpoint, verifySignedCheckpoint } = require('./dots-checkpoint.cjs');

function status() {
  return { sequence: 42, headHash: 'a'.repeat(64), taskCount: 7, paused: false };
}

test('owner-signed checkpoint verifies against the exact journal head', () => {
  const pair = crypto.generateKeyPairSync('ed25519');
  const checkpoint = createSignedCheckpoint(status(), pair.privateKey);
  assert.equal(verifySignedCheckpoint(checkpoint, pair.publicKey, status()), true);
});

test('checkpoint tampering and signer substitution fail closed', () => {
  const pair = crypto.generateKeyPairSync('ed25519');
  const other = crypto.generateKeyPairSync('ed25519');
  const checkpoint = createSignedCheckpoint(status(), pair.privateKey);
  assert.equal(verifySignedCheckpoint({ ...checkpoint, headHash: 'b'.repeat(64) }, pair.publicKey), false);
  assert.equal(verifySignedCheckpoint(checkpoint, other.publicKey), false);
});

test('checkpoint for an old ledger head is not current evidence', () => {
  const pair = crypto.generateKeyPairSync('ed25519');
  const checkpoint = createSignedCheckpoint(status(), pair.privateKey);
  assert.equal(verifySignedCheckpoint(checkpoint, pair.publicKey, { ...status(), sequence: 43 }), false);
  assert.equal(verifySignedCheckpoint(checkpoint, pair.publicKey, { ...status(), headHash: 'c'.repeat(64) }), false);
});

test('checkpoint cannot attest another repository or branch', () => {
  const pair = crypto.generateKeyPairSync('ed25519');
  assert.throws(() => createSignedCheckpoint(status(), pair.privateKey, { branch: 'main' }), /scope_not_allowed/);
  assert.throws(() => createSignedCheckpoint(status(), pair.privateKey, { repository: 'someone/else' }), /scope_not_allowed/);
});
