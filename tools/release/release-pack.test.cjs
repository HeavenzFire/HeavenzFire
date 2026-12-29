'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { build, verify, sha256 } = require('../../src/core/release-pack.js');

const pair = crypto.generateKeyPairSync('ed25519');
const input = {
  commitSha: 'a'.repeat(40),
  cutoverHash: 'b'.repeat(64),
  files: [
    { path: 'zeta/data.bin', sha256: 'c'.repeat(64), size: 9 },
    { path: 'alpha/index.js', sha256: 'd'.repeat(64), size: 12 }
  ],
  readinessScore: 0.97,
  timestamp: '2026-12-29T04:00:00.000Z'
};

test('build sorts files and produces deterministic canonical pack hash/signature', () => {
  const first = build(input, pair.privateKey);
  const second = build({ ...input, files: [...input.files].reverse() }, pair.privateKey);
  assert.deepEqual(first, second);
  assert.equal(first.packId, sha256({
    commitSha: input.commitSha,
    cutoverHash: input.cutoverHash,
    files: first.files,
    totalSize: 21,
    readinessScore: input.readinessScore,
    timestamp: input.timestamp
  }));
  assert.deepEqual(first.files.map(file => file.path), ['alpha/index.js', 'zeta/data.bin']);
  assert.equal(verify(first, pair.publicKey).exitCode, 0);
});

test('duplicate paths are rejected', () => {
  assert.throws(() => build({
    ...input,
    files: [...input.files, input.files[0]]
  }, pair.privateKey), /duplicate_file_path/);
});

test('total size mismatch is rejected during build and verification', () => {
  assert.throws(() => build({ ...input, totalSize: 999 }, pair.privateKey), /total_size_mismatch/);
  const pack = build(input, pair.privateKey);
  pack.totalSize++;
  assert.equal(verify(pack, pair.publicKey).reason, 'total_size_mismatch');
});

test('readiness below 0.90 is held, not accepted', () => {
  const pack = build({ ...input, readinessScore: 0.899 }, pair.privateKey);
  assert.equal(verify(pack, pair.publicKey).decision, 'hold');
  assert.equal(verify(pack, pair.publicKey).exitCode, 1);
});

test('invalid signatures and payload tampering are rejected', () => {
  const pack = build(input, pair.privateKey);
  pack.signature = Buffer.alloc(64, 1).toString('base64');
  assert.equal(verify(pack, pair.publicKey).exitCode, 2);
  const altered = build(input, pair.privateKey);
  altered.files[0].size++;
  assert.equal(verify(altered, pair.publicKey).reason, 'canonical_pack_mismatch');
});

test('unsafe paths, malformed hashes, and invalid sizes are rejected', () => {
  for (const path of ['/rooted', '../escape', 'a/../b', 'a\\b']) {
    assert.throws(() => build({ ...input, files: [{ path, sha256: 'c'.repeat(64), size: 1 }] }, pair.privateKey));
  }
  assert.throws(() => build({ ...input, files: [{ path: 'x', sha256: 'bad', size: 1 }] }, pair.privateKey));
  assert.throws(() => build({ ...input, files: [{ path: 'x', sha256: 'c'.repeat(64), size: -1 }] }, pair.privateKey));
});
