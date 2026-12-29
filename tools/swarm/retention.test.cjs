'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { VERSION, canonicalPayload, build, verify } =
  require('../../src/core/retention-ledger.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  sweepHash: 'b'.repeat(64),
  parentHash: 'c'.repeat(64),
  seq: 1,
  decision: 'ok',
  timestamp: '2026-12-29T11:20:00.000Z'
};

function signed(overrides = {}) {
  return build({ ...base, ...overrides }, keys.privateKey);
}

const options = { publicKey: keys.publicKey };

test('builds and verifies canonical RetentionLedger v1', () => {
  const ledger = signed();
  assert.equal(VERSION, 'RetentionLedger v1');
  assert.match(ledger.ledgerId, /^[a-f0-9]{64}$/);
  assert.match(canonicalPayload(ledger).toString('utf8'), /^\{"version":"RetentionLedger v1"/);
  const result = verify(ledger, options);
  assert.equal(result.decision, 'ok');
  assert.equal(result.exitCode, 0);
  assert.equal(result.seq, 1);
  assert.equal(result.parentHash, base.parentHash);
});

test('accepts positive sequence and reports signed hold with exit 1', () => {
  const result = verify(signed({ seq: 42, decision: 'hold' }), options);
  assert.equal(result.decision, 'hold');
  assert.equal(result.exitCode, 1);
  assert.equal(result.seq, 42);
});

test('rejects zero, negative, fractional and unsafe sequence values', () => {
  for (const seq of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => build({ ...base, seq }, keys.privateKey), /retention_ledger_metadata_invalid/);
  }
});

test('rejects missing or malformed parent, sweep and commit hashes', () => {
  for (const overrides of [
    { parentHash: '' }, { parentHash: null }, { parentHash: 'bad' },
    { sweepHash: 'z'.repeat(64) }, { commitSha: 'bad' },
    { timestamp: 'not-a-date' }, { decision: 'unknown' }
  ]) assert.throws(() => build({ ...base, ...overrides }, keys.privateKey), /retention_ledger_metadata_invalid/);
});

test('rejects tampering, malformed signatures, wrong keys and unknown fields', () => {
  const tampered = signed();
  tampered.seq = 2;
  assert.equal(verify(tampered, options).exitCode, 2);

  const malformed = signed();
  malformed.signature = 'not-base64';
  assert.equal(verify(malformed, options).exitCode, 2);

  const wrong = crypto.generateKeyPairSync('ed25519');
  assert.equal(verify(signed(), { publicKey: wrong.publicKey }).exitCode, 2);
  assert.equal(verify({ ...signed(), extra: true }, options).exitCode, 2);
  assert.equal(verify(null, options).exitCode, 2);
});

test('rejects ledger identity mismatch and non-Ed25519 private keys', () => {
  const ledger = signed();
  ledger.ledgerId = 'f'.repeat(64);
  assert.equal(verify(ledger, options).reason, 'retention_ledger_hash_mismatch');
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => build(base, rsa.privateKey), /private_key_must_be_ed25519/);
});

test('CLI exits 0 for ok, 1 for hold, and 2 for invalid input or signature', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retention-ledger-'));
  try {
    const inputPath = path.join(dir, 'ledger.json');
    const keyPath = path.join(dir, 'public.pem');
    fs.writeFileSync(keyPath, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const cli = path.resolve(__dirname, 'retention.cjs');
    const run = ledger => {
      fs.writeFileSync(inputPath, JSON.stringify(ledger));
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
