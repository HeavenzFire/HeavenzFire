'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { VERSION, canonicalPayload, build, verify } =
  require('../../src/core/sweep-digest.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  heartbeatHash: 'b'.repeat(64),
  sweptCount: 0,
  retainedCount: 0,
  decision: 'ok',
  timestamp: '2026-12-29T11:18:00.000Z'
};

function signed(overrides = {}) {
  return build({ ...base, ...overrides }, keys.privateKey);
}

const options = { publicKey: keys.publicKey };

test('builds and verifies canonical SweepDigest v1 with zero counts', () => {
  const digest = signed();
  assert.equal(VERSION, 'SweepDigest v1');
  assert.match(digest.digestId, /^[a-f0-9]{64}$/);
  assert.match(canonicalPayload(digest).toString('utf8'), /^\{"version":"SweepDigest v1"/);
  const result = verify(digest, options);
  assert.equal(result.decision, 'ok');
  assert.equal(result.exitCode, 0);
  assert.equal(result.sweptCount, 0);
  assert.equal(result.retainedCount, 0);
});

test('accepts non-negative safe integer counts and reports hold with exit 1', () => {
  const result = verify(signed({ sweptCount: 17, retainedCount: 4, decision: 'hold' }), options);
  assert.equal(result.decision, 'hold');
  assert.equal(result.exitCode, 1);
  assert.equal(result.sweptCount, 17);
  assert.equal(result.retainedCount, 4);
});

test('rejects negative, fractional, unsafe counts and malformed metadata', () => {
  for (const overrides of [
    { sweptCount: -1 }, { retainedCount: -1 }, { sweptCount: 1.5 },
    { retainedCount: Number.MAX_SAFE_INTEGER + 1 }, { heartbeatHash: 'z'.repeat(64) },
    { commitSha: 'bad' }, { timestamp: 'not-a-date' }, { decision: 'unknown' }
  ]) assert.throws(() => build({ ...base, ...overrides }, keys.privateKey), /sweep_digest_metadata_invalid/);
});

test('rejects tampering, malformed signatures, wrong keys and unknown fields', () => {
  const tampered = signed();
  tampered.sweptCount = 1;
  assert.equal(verify(tampered, options).exitCode, 2);

  const malformed = signed();
  malformed.signature = 'not-base64';
  assert.equal(verify(malformed, options).exitCode, 2);

  const wrong = crypto.generateKeyPairSync('ed25519');
  assert.equal(verify(signed(), { publicKey: wrong.publicKey }).exitCode, 2);
  assert.equal(verify({ ...signed(), extra: true }, options).exitCode, 2);
  assert.equal(verify(null, options).exitCode, 2);
});

test('rejects digest identity mismatch and non-Ed25519 private keys', () => {
  const digest = signed();
  digest.digestId = 'f'.repeat(64);
  assert.equal(verify(digest, options).reason, 'sweep_digest_hash_mismatch');
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => build(base, rsa.privateKey), /private_key_must_be_ed25519/);
});

test('CLI exits 0 for ok, 1 for hold, and 2 for invalid input or signature', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-digest-'));
  try {
    const inputPath = path.join(dir, 'digest.json');
    const keyPath = path.join(dir, 'public.pem');
    fs.writeFileSync(keyPath, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const cli = path.resolve(__dirname, 'sweep.cjs');
    const run = digest => {
      fs.writeFileSync(inputPath, JSON.stringify(digest));
      return spawnSync(process.execPath, [cli, inputPath, keyPath], { encoding: 'utf8' });
    };
    assert.equal(run(signed()).status, 0);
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
