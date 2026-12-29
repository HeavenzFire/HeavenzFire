'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { VERSION, canonicalPayload, build, verify } = require('../../src/core/seal-anchor.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  sealHash: 'b'.repeat(64),
  seq: 1,
  decision: 'ok',
  timestamp: '2026-12-29T11:42:00.000Z'
};
const signed = (overrides = {}) => build({ ...base, ...overrides }, keys.privateKey);
const options = { publicKey: keys.publicKey };

test('builds and verifies canonical ManifestSealAnchor v1 with real Ed25519', () => {
  const anchor = signed();
  assert.equal(VERSION, 'ManifestSealAnchor v1');
  assert.match(anchor.anchorId, /^[a-f0-9]{64}$/);
  assert.match(anchor.anchorHash, /^[a-f0-9]{64}$/);
  assert.ok(canonicalPayload(anchor).toString('utf8').startsWith('{"version":"ManifestSealAnchor v1"'));
  const result = verify(anchor, options);
  assert.equal(result.decision, 'ok');
  assert.equal(result.exitCode, 0);
  assert.equal(result.anchorHash, anchor.anchorHash);
  assert.equal(result.sealHash, base.sealHash);
  assert.equal(result.seq, 1);
  assert.equal(crypto.verify(null, canonicalPayload(anchor), keys.publicKey, Buffer.from(anchor.signature, 'base64')), true);
});

test('returns hold only for a validly signed hold anchor', () => {
  const result = verify(signed({ decision: 'hold' }), options);
  assert.equal(result.decision, 'hold');
  assert.equal(result.exitCode, 1);
});

test('rejects zero, negative, fractional, unsafe, missing, and nonnumeric sequence values', () => {
  for (const seq of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, undefined, '1', null]) {
    assert.throws(() => build({ ...base, seq }, keys.privateKey), /manifest_seal_anchor_metadata_invalid/);
  }
});

test('rejects missing and malformed commit and hashes, invalid decision, and timestamp', () => {
  for (const overrides of [
    { commitSha: '' }, { commitSha: 'bad' },
    { sealHash: '' }, { sealHash: 'bad' },
    { decision: 'unknown' }, { timestamp: 'not-a-date' }
  ]) assert.throws(() => signed(overrides), /manifest_seal_anchor_metadata_invalid/);
});

test('rejects missing/invalid signatures, tampering, wrong keys, extra fields, and invalid schema', () => {
  const changed = signed();
  changed.sealHash = 'c'.repeat(64);
  assert.equal(verify(changed, options).exitCode, 2);
  const missing = signed();
  delete missing.signature;
  assert.equal(verify(missing, options).exitCode, 2);
  const wrong = crypto.generateKeyPairSync('ed25519');
  assert.equal(verify(signed(), { publicKey: wrong.publicKey }).exitCode, 2);
  assert.equal(verify({ ...signed(), extra: true }, options).exitCode, 2);
  assert.equal(verify(null, options).exitCode, 2);
  const malformed = signed();
  malformed.signature = 'not-base64';
  assert.equal(verify(malformed, options).exitCode, 2);
});

test('rejects anchor and anchor-hash identity mismatches', () => {
  const badId = signed();
  badId.anchorId = 'f'.repeat(64);
  assert.equal(verify(badId, options).reason, 'manifest_seal_anchor_id_mismatch');
  const badHash = signed();
  badHash.anchorHash = 'f'.repeat(64);
  assert.equal(verify(badHash, options).reason, 'manifest_seal_anchor_hash_mismatch');
});

test('rejects non-Ed25519 signing keys', () => {
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => build(base, rsa.privateKey), /private_key_must_be_ed25519/);
});

test('CLI exits 0 for ok, 1 for hold, and 2 for invalid signature or input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manifest-seal-anchor-'));
  try {
    const input = path.join(dir, 'anchor.json');
    const key = path.join(dir, 'public.pem');
    fs.writeFileSync(key, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const cli = path.resolve(__dirname, 'anchor.cjs');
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
      encoding: 'utf8', env: { ...process.env, MANIFEST_SEAL_ANCHOR_PUBLIC_KEY: '' }
    }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
