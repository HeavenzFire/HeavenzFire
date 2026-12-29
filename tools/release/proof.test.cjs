'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const proof = require('../../src/core/proof-envelope.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  releaseIndexHash: 'b'.repeat(64),
  certificateHash: 'c'.repeat(64),
  receiptHash: 'd'.repeat(64),
  decision: 'ok',
  timestamp: '2026-12-29T11:10:00.000Z'
};

function make(overrides = {}) {
  return proof.build({ ...base, ...overrides }, keys.privateKey);
}

test('builds a canonical signed proof envelope and verifies it', () => {
  const envelope = make();
  assert.equal(envelope.envelopeId, proof.sha256(base));
  assert.equal(proof.verify(envelope, keys.publicKey).exitCode, 0);
  assert.equal(proof.verify(envelope, keys.publicKey).decision, 'ok');
});

test('valid signed hold returns exit code 1', () => {
  assert.equal(proof.verify(make({ decision: 'hold' }), keys.publicKey).exitCode, 1);
});

test('rejects every missing evidence hash while building', () => {
  for (const field of ['releaseIndexHash', 'certificateHash', 'receiptHash']) {
    assert.throws(() => make({ [field]: undefined }), /proof_envelope_metadata_invalid/);
  }
});

test('rejects malformed commit and hash values', () => {
  assert.throws(() => make({ commitSha: 'bad' }), /proof_envelope_metadata_invalid/);
  assert.throws(() => make({ receiptHash: 'z'.repeat(64) }), /proof_envelope_metadata_invalid/);
});

test('rejects missing and malformed hashes during verification', () => {
  const envelope = make();
  delete envelope.receiptHash;
  assert.equal(proof.verify(envelope, keys.publicKey).exitCode, 2);
  const malformed = make();
  malformed.certificateHash = '';
  assert.equal(proof.verify(malformed, keys.publicKey).exitCode, 2);
});

test('rejects an altered signature', () => {
  const envelope = make();
  envelope.signature = Buffer.alloc(64).toString('base64');
  assert.equal(proof.verify(envelope, keys.publicKey).reason, 'signature_invalid');
});

test('rejects a signature from a different Ed25519 key', () => {
  const other = crypto.generateKeyPairSync('ed25519');
  assert.equal(proof.verify(make(), other.publicKey).exitCode, 2);
});

test('rejects changed evidence with the original signature', () => {
  const envelope = make();
  envelope.releaseIndexHash = 'e'.repeat(64);
  assert.equal(proof.verify(envelope, keys.publicKey).exitCode, 2);
});

test('rejects unknown fields and noncanonical envelope identities', () => {
  const envelope = make();
  envelope.extra = true;
  assert.equal(proof.verify(envelope, keys.publicKey).exitCode, 2);
  const altered = make();
  altered.envelopeId = 'f'.repeat(64);
  assert.equal(proof.verify(altered, keys.publicKey).reason, 'envelope_hash_mismatch');
});

test('canonical serialization is stable across object key order', () => {
  const envelope = make();
  const reordered = Object.fromEntries(Object.entries(envelope).reverse());
  assert.equal(proof.canonical(envelope), proof.canonical(reordered));
  assert.equal(proof.verify(reordered, keys.publicKey).exitCode, 0);
});

test('CLI exits 0 for ok, 1 for hold, and 2 for invalid input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-envelope-'));
  try {
    const envelopePath = path.join(dir, 'proof.json');
    const keyPath = path.join(dir, 'public.pem');
    const cliPath = path.resolve(__dirname, 'proof.cjs');
    fs.writeFileSync(keyPath, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const run = envelope => {
      fs.writeFileSync(envelopePath, JSON.stringify(envelope));
      return spawnSync(process.execPath, [cliPath, envelopePath, keyPath], { encoding: 'utf8' });
    };
    assert.equal(run(make()).status, 0);
    assert.equal(run(make({ decision: 'hold' })).status, 1);
    fs.writeFileSync(envelopePath, '{invalid');
    assert.equal(spawnSync(process.execPath, [cliPath, envelopePath, keyPath], { encoding: 'utf8' }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
