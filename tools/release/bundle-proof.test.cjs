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
} = require('../../src/core/bundle-proof.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  attestationHash: 'b'.repeat(64),
  bundleHash: 'c'.repeat(64),
  decision: 'ok',
  timestamp: '2026-12-29T11:50:00.000Z'
};
const signed = (overrides = {}) => build({ ...base, ...overrides }, keys.privateKey);
const options = { publicKey: keys.publicKey };

test('builds and verifies canonical ReleaseBundleProof v1 with real Ed25519', () => {
  const proof = signed();
  assert.equal(VERSION, 'ReleaseBundleProof v1');
  assert.match(proof.proofId, /^[a-f0-9]{64}$/);
  assert.ok(canonicalPayload(proof).toString('utf8').startsWith('{"version":"ReleaseBundleProof v1"'));
  const result = verify(proof, options);
  assert.equal(result.decision, 'ok');
  assert.equal(result.exitCode, 0);
  assert.equal(result.attestationHash, base.attestationHash);
  assert.equal(result.bundleHash, base.bundleHash);
  assert.equal(crypto.verify(null, canonicalPayload(proof), keys.publicKey,
    Buffer.from(proof.signature, 'base64')), true);
});

test('returns hold only for a validly signed hold proof', () => {
  const result = verify(signed({ decision: 'hold' }), options);
  assert.equal(result.decision, 'hold');
  assert.equal(result.exitCode, 1);
});

test('rejects missing and malformed commit, attestation hash, bundle hash, decision, and timestamp', () => {
  for (const overrides of [
    { commitSha: '' }, { commitSha: 'bad' },
    { attestationHash: '' }, { attestationHash: 'bad' },
    { bundleHash: '' }, { bundleHash: 'bad' },
    { decision: 'unknown' }, { timestamp: 'not-a-date' }
  ]) assert.throws(() => signed(overrides), /release_bundle_proof_metadata_invalid/);
});

test('rejects absent hashes, absent signature, and absent public key on verification', () => {
  const noAttestation = signed();
  delete noAttestation.attestationHash;
  assert.equal(verify(noAttestation, options).exitCode, 2);
  const noBundle = signed();
  delete noBundle.bundleHash;
  assert.equal(verify(noBundle, options).exitCode, 2);
  const noSignature = signed();
  delete noSignature.signature;
  assert.equal(verify(noSignature, options).exitCode, 2);
  assert.equal(verify(signed()).exitCode, 2);
});

test('rejects tampering, wrong keys, extra fields, and malformed schema', () => {
  const changed = signed();
  changed.bundleHash = 'd'.repeat(64);
  assert.equal(verify(changed, options).exitCode, 2);
  const wrong = crypto.generateKeyPairSync('ed25519');
  assert.equal(verify(signed(), { publicKey: wrong.publicKey }).exitCode, 2);
  assert.equal(verify({ ...signed(), extra: true }, options).exitCode, 2);
  assert.equal(verify(null, options).exitCode, 2);
  const malformed = signed();
  malformed.signature = 'not-base64';
  assert.equal(verify(malformed, options).exitCode, 2);
});

test('rejects proof identity mismatch and non-Ed25519 signing keys', () => {
  const proof = signed();
  proof.proofId = 'f'.repeat(64);
  assert.equal(verify(proof, options).reason, 'release_bundle_proof_id_mismatch');
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => build(base, rsa.privateKey), /private_key_must_be_ed25519/);
});

test('canonical hashing is independent of object key order', () => {
  assert.equal(canonical({ z: 1, a: { y: 2, x: 3 } }),
    canonical({ a: { x: 3, y: 2 }, z: 1 }));
});

test('CLI exits 0 for ok, 1 for hold, and 2 for invalid signature or input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-bundle-proof-'));
  try {
    const input = path.join(dir, 'proof.json');
    const key = path.join(dir, 'public.pem');
    fs.writeFileSync(key, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const cli = path.resolve(__dirname, 'proof.cjs');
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
      encoding: 'utf8', env: { ...process.env, RELEASE_BUNDLE_PROOF_PUBLIC_KEY: '' }
    }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
