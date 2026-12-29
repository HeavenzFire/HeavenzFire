'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { VERSION, canonicalPayload, build, verify } = require('../../src/core/parity-attestor.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  anchorHash: 'b'.repeat(64),
  parityScore: 0.95,
  decision: 'ok',
  timestamp: '2026-12-29T11:25:00.000Z'
};
const signed = (overrides = {}) => build({ ...base, ...overrides }, keys.privateKey);
const options = { publicKey: keys.publicKey };

test('builds and verifies canonical ParityAttestation v1', () => {
  const attestation = signed();
  assert.equal(VERSION, 'ParityAttestation v1');
  assert.match(attestation.attestationId, /^[a-f0-9]{64}$/);
  assert.match(canonicalPayload(attestation).toString('utf8'), /^\{"version":"ParityAttestation v1"/);
  const result = verify(attestation, options);
  assert.equal(result.decision, 'ok');
  assert.equal(result.exitCode, 0);
  assert.equal(result.parityScore, 0.95);
  assert.equal(result.anchorHash, base.anchorHash);
});

test('holds parity below 0.90 even with a valid signature', () => {
  const result = verify(signed({ parityScore: 0.89 }), options);
  assert.equal(result.decision, 'hold');
  assert.equal(result.exitCode, 1);
  assert.equal(result.reason, 'parity_below_threshold');
});

test('honors a signed hold at or above threshold', () => {
  const result = verify(signed({ decision: 'hold' }), options);
  assert.equal(result.decision, 'hold');
  assert.equal(result.exitCode, 1);
});

test('rejects malformed commit and anchor hashes, scores, and metadata', () => {
  for (const overrides of [
    { commitSha: 'bad' }, { anchorHash: '' }, { anchorHash: 'bad' },
    { parityScore: -0.1 }, { parityScore: 1.1 }, { parityScore: NaN },
    { timestamp: 'not-a-date' }, { decision: 'unknown' }
  ]) assert.throws(() => signed(overrides), /parity_attestation_metadata_invalid/);
});

test('rejects tampering, malformed signatures, wrong keys, and unknown fields', () => {
  const tampered = signed();
  tampered.parityScore = 0.99;
  assert.equal(verify(tampered, options).exitCode, 2);
  const malformed = signed();
  malformed.signature = 'not-base64';
  assert.equal(verify(malformed, options).exitCode, 2);
  const wrong = crypto.generateKeyPairSync('ed25519');
  assert.equal(verify(signed(), { publicKey: wrong.publicKey }).exitCode, 2);
  assert.equal(verify({ ...signed(), extra: true }, options).exitCode, 2);
  assert.equal(verify(null, options).exitCode, 2);
});

test('rejects identity mismatch and non-Ed25519 private keys', () => {
  const attestation = signed();
  attestation.attestationId = 'f'.repeat(64);
  assert.equal(verify(attestation, options).reason, 'parity_attestation_hash_mismatch');
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => build(base, rsa.privateKey), /private_key_must_be_ed25519/);
});

test('CLI exits 0 for ok, 1 for hold, and 2 for invalid input or signature', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-attest-'));
  try {
    const inputPath = path.join(dir, 'attestation.json');
    const keyPath = path.join(dir, 'public.pem');
    fs.writeFileSync(keyPath, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const cli = path.resolve(__dirname, 'parity-attest.cjs');
    const run = attestation => {
      fs.writeFileSync(inputPath, JSON.stringify(attestation));
      return spawnSync(process.execPath, [cli, inputPath, keyPath], { encoding: 'utf8' });
    };
    assert.equal(run(signed()).status, 0);
    assert.equal(run(signed({ parityScore: 0.5 })).status, 1);
    assert.equal(run(signed({ decision: 'hold' })).status, 1);
    const invalid = signed();
    invalid.signature = 'bad';
    assert.equal(run(invalid).status, 2);
    fs.writeFileSync(inputPath, '{invalid');
    assert.equal(spawnSync(process.execPath, [cli, inputPath, keyPath], { encoding: 'utf8' }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
