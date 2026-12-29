'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  VERSION, canonical, canonicalPayload, build, verify
} = require('../../src/core/handoff-attestation.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  receiptHash: 'b'.repeat(64),
  operatorHash: 'c'.repeat(64),
  decision: 'attest',
  timestamp: '2026-12-29T11:47:00.000Z'
};
const signed = (overrides = {}) => build({ ...base, ...overrides }, keys.privateKey);
const options = { publicKey: keys.publicKey };

test('builds and verifies canonical HandoffAttestation v1 with real Ed25519', () => {
  const attestation = signed();
  assert.equal(VERSION, 'HandoffAttestation v1');
  assert.match(attestation.attestationId, /^[a-f0-9]{64}$/);
  assert.ok(canonicalPayload(attestation).toString('utf8').startsWith('{"version":"HandoffAttestation v1"'));
  const result = verify(attestation, options);
  assert.equal(result.decision, 'attest');
  assert.equal(result.exitCode, 0);
  assert.equal(result.receiptHash, base.receiptHash);
  assert.equal(result.operatorHash, base.operatorHash);
  assert.equal(crypto.verify(null, canonicalPayload(attestation), keys.publicKey,
    Buffer.from(attestation.signature, 'base64')), true);
});

test('returns hold only for a validly signed hold attestation', () => {
  const result = verify(signed({ decision: 'hold' }), options);
  assert.equal(result.decision, 'hold');
  assert.equal(result.exitCode, 1);
});

test('rejects missing and malformed commit, receipt hash, operator hash, decision, and timestamp', () => {
  for (const overrides of [
    { commitSha: '' }, { commitSha: 'bad' },
    { receiptHash: '' }, { receiptHash: 'bad' },
    { operatorHash: '' }, { operatorHash: 'bad' },
    { decision: 'unknown' }, { timestamp: 'not-a-date' }
  ]) assert.throws(() => signed(overrides), /handoff_attestation_metadata_invalid/);
});

test('rejects absent hashes, absent signature, and absent public key on verification', () => {
  const noReceipt = signed();
  delete noReceipt.receiptHash;
  assert.equal(verify(noReceipt, options).exitCode, 2);
  const noOperator = signed();
  delete noOperator.operatorHash;
  assert.equal(verify(noOperator, options).exitCode, 2);
  const noSignature = signed();
  delete noSignature.signature;
  assert.equal(verify(noSignature, options).exitCode, 2);
  assert.equal(verify(signed()).exitCode, 2);
});

test('rejects tampering, wrong keys, extra fields, and malformed schema', () => {
  const changed = signed();
  changed.operatorHash = 'd'.repeat(64);
  assert.equal(verify(changed, options).exitCode, 2);
  const wrong = crypto.generateKeyPairSync('ed25519');
  assert.equal(verify(signed(), { publicKey: wrong.publicKey }).exitCode, 2);
  assert.equal(verify({ ...signed(), extra: true }, options).exitCode, 2);
  assert.equal(verify(null, options).exitCode, 2);
  const malformed = signed();
  malformed.signature = 'not-base64';
  assert.equal(verify(malformed, options).exitCode, 2);
});

test('rejects attestation identity mismatch and non-Ed25519 signing keys', () => {
  const attestation = signed();
  attestation.attestationId = 'f'.repeat(64);
  assert.equal(verify(attestation, options).reason, 'handoff_attestation_id_mismatch');
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => build(base, rsa.privateKey), /private_key_must_be_ed25519/);
});

test('canonical hashing is independent of object key order', () => {
  assert.equal(canonical({ z: 1, a: { y: 2, x: 3 } }),
    canonical({ a: { x: 3, y: 2 }, z: 1 }));
});

test('CLI exits 0 for attest, 1 for hold, and 2 for invalid signature or input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-attestation-'));
  try {
    const input = path.join(dir, 'attestation.json');
    const key = path.join(dir, 'public.pem');
    fs.writeFileSync(key, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const cli = path.resolve(__dirname, 'attest.cjs');
    const run = value => {
      fs.writeFileSync(input, JSON.stringify(value));
      return spawnSync(process.execPath, [cli, input, key], { encoding: 'utf8' });
    };
    assert.equal(run(signed()).status, 0);
    assert.equal(run(signed({ decision: 'hold' })).status, 1);
    const invalid = signed();
    invalid.signature = 'bad';
    assert.equal(run(invalid).status, 2);
    fs.writeFileSync(input, '{invalid');
    assert.equal(spawnSync(process.execPath, [cli, input, key], { encoding: 'utf8' }).status, 2);
    assert.equal(spawnSync(process.execPath, [cli, input], {
      encoding: 'utf8', env: { ...process.env, HANDOFF_ATTESTATION_PUBLIC_KEY: '' }
    }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
