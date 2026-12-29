'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const releaseIndex = require('../../src/core/release-index.js');

const keys = crypto.generateKeyPairSync('ed25519');
const commitSha = 'a'.repeat(40);
const tombstoneHash = 'b'.repeat(64);
const certificateHash = 'c'.repeat(64);
const modules = [
  { name: 'zeta', hash: 'e'.repeat(64) },
  { name: 'alpha', hash: 'd'.repeat(64) }
];

function make(overrides = {}) {
  return releaseIndex.build({
    commitSha, tombstoneHash, certificateHash, modules,
    decision: 'ok', timestamp: '2026-12-29T11:00:00.000Z',
    ...overrides
  }, keys.privateKey);
}

test('builds sorted modules and verifies a signed release index', () => {
  const index = make();
  assert.deepEqual(index.modules.map(module => module.name), ['alpha', 'zeta']);
  const result = releaseIndex.verify(index, keys.publicKey);
  assert.equal(result.exitCode, 0);
  assert.equal(result.decision, 'ok');
});

test('accepts a valid signed hold with exit code 1', () => {
  assert.equal(releaseIndex.verify(make({ decision: 'hold' }), keys.publicKey).exitCode, 1);
});

test('rejects duplicate module names', () => {
  assert.throws(() => make({ modules: [...modules, modules[0]] }), /duplicate_module_name/);
});

test('rejects duplicate module hashes', () => {
  assert.throws(() => make({ modules: [
    { name: 'alpha', hash: 'd'.repeat(64) },
    { name: 'beta', hash: 'd'.repeat(64) }
  ] }), /duplicate_module_hash/);
});

test('rejects missing or malformed module hashes', () => {
  assert.throws(() => make({ modules: [{ name: 'missing-hash' }] }), /invalid_module_entry/);
  const index = make();
  index.modules[0].hash = '';
  assert.equal(releaseIndex.verify(index, keys.publicKey).exitCode, 2);
});

test('rejects unsorted module lists instead of silently normalizing signed data', () => {
  const index = make();
  index.modules.reverse();
  assert.equal(releaseIndex.verify(index, keys.publicKey).reason, 'modules_not_canonical');
});

test('rejects a modified signature', () => {
  const index = make();
  index.signature = Buffer.alloc(64).toString('base64');
  assert.equal(releaseIndex.verify(index, keys.publicKey).reason, 'signature_invalid');
});

test('rejects a signature from another Ed25519 key', () => {
  const other = crypto.generateKeyPairSync('ed25519');
  assert.equal(releaseIndex.verify(make(), other.publicKey).exitCode, 2);
});

test('rejects changed index fields even when the original signature remains', () => {
  const index = make();
  index.certificateHash = 'f'.repeat(64);
  assert.equal(releaseIndex.verify(index, keys.publicKey).exitCode, 2);
});

test('rejects invalid metadata and unknown fields', () => {
  assert.throws(() => make({ commitSha: 'bad' }), /release_index_metadata_invalid/);
  const index = make();
  index.extra = true;
  assert.equal(releaseIndex.verify(index, keys.publicKey).exitCode, 2);
});

test('canonical bytes and index hash are stable across object key order', () => {
  const index = make();
  const reordered = Object.fromEntries(Object.entries(index).reverse());
  assert.deepEqual(Buffer.from(releaseIndex.canonical(index)), Buffer.from(releaseIndex.canonical(reordered)));
  assert.equal(releaseIndex.verify(reordered, keys.publicKey).exitCode, 0);
});

test('CLI exits 0 for ok, 1 for hold, and 2 for invalid input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-index-'));
  try {
    const indexPath = path.join(dir, 'index.json');
    const keyPath = path.join(dir, 'public.pem');
    const cliPath = path.join(__dirname, 'release-index.cjs');
    fs.writeFileSync(keyPath, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const run = index => {
      fs.writeFileSync(indexPath, JSON.stringify(index));
      return spawnSync(process.execPath, [cliPath, indexPath, keyPath], { encoding: 'utf8' });
    };
    assert.equal(run(make()).status, 0);
    assert.equal(run(make({ decision: 'hold' })).status, 1);
    fs.writeFileSync(indexPath, '{invalid');
    assert.equal(spawnSync(process.execPath, [cliPath, indexPath, keyPath], { encoding: 'utf8' }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
