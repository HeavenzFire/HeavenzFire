'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { create, evaluate, sha256 } = require('../../src/core/bootstrap-attestor.js');

const pair = crypto.generateKeyPairSync('ed25519');
const input = {
  commitSha: 'a'.repeat(40),
  releasePackHash: 'b'.repeat(64),
  checkpointHash: 'c'.repeat(64),
  nodeVersion: 'v22.14.0',
  platform: 'linux-x64',
  bootTimeMs: 1250,
  activeDots: 144,
  timestamp: '2026-12-29T04:30:00.000Z'
};

test('creates canonical signed BootstrapAttestation v1 and evaluates ready', () => {
  const attestation = create(input, pair.privateKey);
  assert.equal(attestation.version, 1);
  assert.equal(attestation.attestationId, sha256({
    version: 1, commitSha: input.commitSha, releasePackHash: input.releasePackHash,
    checkpointHash: input.checkpointHash, nodeVersion: input.nodeVersion,
    platform: input.platform, bootTimeMs: input.bootTimeMs, activeDots: input.activeDots,
    decision: 'ready', timestamp: input.timestamp
  }));
  assert.equal(evaluate(attestation, { publicKey: pair.publicKey }).exitCode, 0);
  assert.deepEqual(attestation, create(input, pair.privateKey));
});

test('holds when active dots exceed the configured ceiling', () => {
  const attestation = create({ ...input, activeDots: 10001 }, pair.privateKey);
  const result = evaluate(attestation, { publicKey: pair.publicKey });
  assert.equal(result.decision, 'hold');
  assert.equal(result.exitCode, 1);
});

test('rejects boot time above 30000ms', () => {
  const attestation = create({ ...input, bootTimeMs: 30001 }, pair.privateKey);
  const result = evaluate(attestation, { publicKey: pair.publicKey });
  assert.equal(result.reason, 'boot_time_exceeds_limit');
  assert.equal(result.exitCode, 2);
});

test('rejects missing hashes before signature acceptance', () => {
  const attestation = create(input, pair.privateKey);
  attestation.checkpointHash = '';
  assert.equal(evaluate(attestation, { publicKey: pair.publicKey }).exitCode, 2);
  assert.equal(evaluate({ ...attestation, checkpointHash: 'd'.repeat(64) }, { publicKey: pair.publicKey }).reason, 'signature_invalid');
});

test('rejects invalid signatures and signed payload tampering', () => {
  const badSignature = create(input, pair.privateKey);
  badSignature.signature = Buffer.alloc(64, 7).toString('base64');
  assert.equal(evaluate(badSignature, { publicKey: pair.publicKey }).reason, 'signature_invalid');
  const altered = create(input, pair.privateKey);
  altered.activeDots++;
  assert.equal(evaluate(altered, { publicKey: pair.publicKey }).reason, 'signature_invalid');
});

test('rejects commit mismatch, malformed metadata, and unexpected fields', () => {
  const attestation = create(input, pair.privateKey);
  assert.equal(evaluate(attestation, { publicKey: pair.publicKey, expectedCommitSha: 'd'.repeat(40) }).reason, 'commit_mismatch');
  assert.equal(evaluate({ ...attestation, extra: true }, { publicKey: pair.publicKey }).reason, 'attestation_fields_invalid');
  assert.equal(evaluate({ ...attestation, bootTimeMs: -1 }, { publicKey: pair.publicKey }).exitCode, 2);
});
