'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { VERSION, canonicalPayload, build, verify } = require('../../src/core/handoff-index.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  sealHash: 'b'.repeat(64),
  auditHash: 'c'.repeat(64),
  seq: 1,
  decision: 'ok',
  timestamp: '2026-12-29T11:35:00.000Z'
};
const signed = (overrides = {}) => build({ ...base, ...overrides }, keys.privateKey);
const options = { publicKey: keys.publicKey };

test('builds and verifies canonical HandoffAuditIndex v1 with real Ed25519', () => {
  const index = signed();
  assert.equal(VERSION, 'HandoffAuditIndex v1');
  assert.match(index.indexId, /^[a-f0-9]{64}$/);
  assert.ok(canonicalPayload(index).toString('utf8').startsWith('{"version":"HandoffAuditIndex v1"'));
  const result = verify(index, options);
  assert.equal(result.decision, 'ok');
  assert.equal(result.exitCode, 0);
  assert.equal(result.seq, 1);
  assert.equal(result.sealHash, base.sealHash);
  assert.equal(result.auditHash, base.auditHash);
});

test('holds a correctly signed hold index', () => {
  const result = verify(signed({ decision: 'hold' }), options);
  assert.equal(result.decision, 'hold');
  assert.equal(result.exitCode, 1);
});

test('rejects zero, negative, fractional, unsafe, and missing sequence values', () => {
  for (const seq of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, undefined]) {
    const input = { ...base };
    if (seq === undefined) delete input.seq;
    else input.seq = seq;
    assert.throws(() => build(input, keys.privateKey), /handoff_audit_index_metadata_invalid/);
  }
});

test('rejects missing and malformed hashes, commit, decision, and timestamp', () => {
  for (const overrides of [
    { commitSha: '' }, { commitSha: 'bad' },
    { sealHash: '' }, { sealHash: 'bad' },
    { auditHash: '' }, { auditHash: 'bad' },
    { decision: 'unknown' }, { timestamp: 'not-a-date' }
  ]) assert.throws(() => signed(overrides), /handoff_audit_index_metadata_invalid/);
});

test('rejects tampering, missing signature, wrong keys, extra fields, and invalid schema', () => {
  const changed = signed();
  changed.auditHash = 'd'.repeat(64);
  assert.equal(verify(changed, options).exitCode, 2);
  const missing = signed();
  delete missing.signature;
  assert.equal(verify(missing, options).exitCode, 2);
  const wrong = crypto.generateKeyPairSync('ed25519');
  assert.equal(verify(signed(), { publicKey: wrong.publicKey }).exitCode, 2);
  assert.equal(verify({ ...signed(), extra: true }, options).exitCode, 2);
  assert.equal(verify(null, options).exitCode, 2);
});

test('rejects identity mismatch and non-Ed25519 signing keys', () => {
  const index = signed();
  index.indexId = 'f'.repeat(64);
  assert.equal(verify(index, options).reason, 'handoff_audit_index_hash_mismatch');
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => build(base, rsa.privateKey), /private_key_must_be_ed25519/);
});

test('CLI exits 0 for ok, 1 for hold, and 2 for invalid signature or input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-index-'));
  try {
    const input = path.join(dir, 'index.json');
    const key = path.join(dir, 'public.pem');
    fs.writeFileSync(key, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const cli = path.resolve(__dirname, 'index.cjs');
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
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
