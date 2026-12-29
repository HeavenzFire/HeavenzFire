'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { build, verify, sha256 } = require('../../src/core/handoff-manifest.js');

const pair = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  promotionHash: 'b'.repeat(64),
  checkpointHash: 'c'.repeat(64),
  openPrs: [579, 580],
  nextActions: ['verify CI', 'review blockers'],
  blockers: [],
  timestamp: '2026-12-29T04:34:00.000Z'
};

function make(overrides = {}) {
  return build({ ...base, ...overrides }, pair.privateKey);
}

test('builds canonical HandoffManifest v1 and verifies Ed25519 signature', () => {
  const manifest = make();
  assert.equal(manifest.version, 1);
  assert.equal(manifest.handoffId, sha256({
    version: 1, ...base
  }));
  assert.equal(verify(manifest, pair.publicKey).exitCode, 0);
  assert.deepEqual(manifest, make());
});

test('holds when promotion or checkpoint hash is missing', () => {
  assert.equal(verify(make({ promotionHash: '' }), pair.publicKey).exitCode, 1);
  assert.equal(verify(make({ checkpointHash: '' }), pair.publicKey).exitCode, 1);
});

test('holds when nextActions is empty or contains a blank action', () => {
  assert.equal(verify(make({ nextActions: [] }), pair.publicKey).exitCode, 1);
  assert.equal(verify(make({ nextActions: ['  '] }), pair.publicKey).exitCode, 1);
});

test('rejects invalid signatures and tampered payloads', () => {
  const manifest = make();
  const tampered = { ...manifest, blockers: ['changed'] };
  assert.equal(verify(tampered, pair.publicKey).exitCode, 2);
  const badSignature = { ...manifest, signature: 'not-base64' };
  assert.equal(verify(badSignature, pair.publicKey).exitCode, 2);
});

test('rejects malformed metadata, extra keys, and commit mismatch', () => {
  const manifest = make();
  assert.equal(verify({ ...manifest, extra: true }, pair.publicKey).exitCode, 2);
  assert.equal(verify({ ...manifest, timestamp: 'not-a-date' }, pair.publicKey).exitCode, 2);
  assert.equal(verify(manifest, pair.publicKey, {
    expectedCommitSha: 'd'.repeat(40)
  }).exitCode, 2);
});

test('rejects non-Ed25519 signing keys', () => {
  const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => make(), { name: 'AssertionError' });
  assert.throws(() => build(base, pair.privateKey), /private_key_must_be_ed25519/);
});
