'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const closure = require('../../src/core/archive-closure.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  parityHash: 'b'.repeat(64),
  proofHash: 'c'.repeat(64),
  openBlockers: 0,
  decision: 'close',
  timestamp: '2026-12-29T11:15:00.000Z'
};

function make(overrides = {}) {
  return closure.build({ ...base, ...overrides }, keys.privateKey);
}

test('builds canonical ArchiveClosure v1 and verifies signed zero-blocker closure', () => {
  const record = make();
  assert.equal(record.closureId, closure.sha256({
    commitSha: base.commitSha, parityHash: base.parityHash,
    proofHash: base.proofHash, openBlockers: 0,
    decision: 'close', timestamp: base.timestamp
  }));
  assert.equal(closure.verify(record, keys.publicKey).exitCode, 0);
  assert.equal(closure.verify(record, keys.publicKey).decision, 'close');
});

test('holds a validly signed closure when blockers remain', () => {
  const record = make({ openBlockers: 2, decision: 'hold' });
  const result = closure.verify(record, keys.publicKey);
  assert.equal(result.exitCode, 1);
  assert.equal(result.reason, 'open_blockers_remaining');
});

test('rejects missing or malformed evidence hashes and invalid metadata', () => {
  for (const overrides of [
    { parityHash: '' }, { proofHash: null }, { parityHash: 'z'.repeat(64) },
    { commitSha: 'bad' }, { openBlockers: -1 }, { openBlockers: 0.5 },
    { openBlockers: 1, decision: 'close' }, { decision: 'unknown' },
    { timestamp: 'not-a-date' }
  ]) {
    assert.throws(() => make(overrides), /archive_closure_metadata_invalid/);
  }
});

test('rejects altered payload, wrong key, malformed signature and unknown fields', () => {
  const altered = make();
  altered.proofHash = 'd'.repeat(64);
  assert.equal(closure.verify(altered, keys.publicKey).exitCode, 2);
  const wrongKey = crypto.generateKeyPairSync('ed25519');
  assert.equal(closure.verify(make(), wrongKey.publicKey).reason, 'signature_invalid');
  const badSignature = make();
  badSignature.signature = 'not-base64';
  assert.equal(closure.verify(badSignature, keys.publicKey).exitCode, 2);
  const extra = make();
  extra.unexpected = true;
  assert.equal(closure.verify(extra, keys.publicKey).exitCode, 2);
});

test('rejects closure identity mismatch and non-Ed25519 signing keys', () => {
  const record = make();
  record.closureId = 'f'.repeat(64);
  assert.equal(closure.verify(record, keys.publicKey).reason, 'closure_hash_mismatch');
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => make(), /archive_closure_metadata_invalid/); // baseline metadata remains valid
  assert.throws(() => closure.build(base, rsa.privateKey), /private_key_must_be_ed25519/);
});

test('CLI exits 0 close, 1 hold, and 2 invalid', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-closure-'));
  try {
    const closurePath = path.join(dir, 'closure.json');
    const keyPath = path.join(dir, 'public.pem');
    const cliPath = path.resolve(__dirname, 'close.cjs');
    fs.writeFileSync(keyPath, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const run = record => {
      fs.writeFileSync(closurePath, JSON.stringify(record));
      return spawnSync(process.execPath, [cliPath, closurePath, keyPath], { encoding: 'utf8' });
    };
    assert.equal(run(make()).status, 0);
    assert.equal(run(make({ openBlockers: 1, decision: 'hold' })).status, 1);
    fs.writeFileSync(closurePath, '{invalid');
    assert.equal(spawnSync(process.execPath, [cliPath, closurePath, keyPath], { encoding: 'utf8' }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
