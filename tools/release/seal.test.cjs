'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  VERSION, canonicalPayload, build, verify
} = require('../../src/core/bundle-seal.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  parityHash: 'b'.repeat(64),
  bundleHash: 'c'.repeat(64),
  fileCount: 3,
  decision: 'ok',
  timestamp: '2026-12-29T11:27:00.000Z'
};
const signed = (overrides = {}) => build({ ...base, ...overrides }, keys.privateKey);
const options = { publicKey: keys.publicKey };

test('builds and verifies canonical BundleSeal v1', () => {
  const seal = signed();
  assert.equal(VERSION, 'BundleSeal v1');
  assert.match(seal.sealId, /^[a-f0-9]{64}$/);
  assert.match(canonicalPayload(seal).toString('utf8'), /^\{"version":"BundleSeal v1"/);
  const result = verify(seal, options);
  assert.equal(result.decision, 'ok');
  assert.equal(result.exitCode, 0);
  assert.equal(result.fileCount, 3);
  assert.equal(result.parityHash, base.parityHash);
  assert.equal(result.bundleHash, base.bundleHash);
});

test('holds a correctly signed empty bundle', () => {
  const result = verify(signed({ fileCount: 0 }), options);
  assert.equal(result.decision, 'hold');
  assert.equal(result.exitCode, 1);
  assert.equal(result.reason, 'bundle_empty');
});

test('honors an explicit signed hold', () => {
  const result = verify(signed({ decision: 'hold' }), options);
  assert.equal(result.decision, 'hold');
  assert.equal(result.exitCode, 1);
});

test('rejects malformed hashes, commit, file counts, decisions, and timestamps', () => {
  for (const overrides of [
    { commitSha: 'bad' }, { parityHash: '' }, { parityHash: 'bad' },
    { bundleHash: '' }, { bundleHash: 'bad' }, { fileCount: -1 },
    { fileCount: 1.5 }, { fileCount: Number.MAX_SAFE_INTEGER + 1 },
    { timestamp: 'not-a-date' }, { decision: 'unknown' }
  ]) assert.throws(() => signed(overrides), /bundle_seal_metadata_invalid/);
});

test('rejects tampering, malformed signatures, wrong keys, unknown fields, and bad schema', () => {
  const tampered = signed();
  tampered.fileCount = 9;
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
  const seal = signed();
  seal.sealId = 'f'.repeat(64);
  assert.equal(verify(seal, options).reason, 'bundle_seal_hash_mismatch');
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => build(base, rsa.privateKey), /private_key_must_be_ed25519/);
});

test('CLI exits 0 for ok, 1 for hold, and 2 for invalid signature or input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-seal-'));
  try {
    const inputPath = path.join(dir, 'seal.json');
    const keyPath = path.join(dir, 'public.pem');
    fs.writeFileSync(keyPath, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const cli = path.resolve(__dirname, 'seal.cjs');
    const run = seal => {
      fs.writeFileSync(inputPath, JSON.stringify(seal));
      return spawnSync(process.execPath, [cli, inputPath, keyPath], { encoding: 'utf8' });
    };
    assert.equal(run(signed()).status, 0);
    assert.equal(run(signed({ fileCount: 0 })).status, 1);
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
