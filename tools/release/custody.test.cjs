'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { VERSION, canonical, canonicalPayload, build, verify } = require('../../src/core/custody-ledger.js');
const keys = crypto.generateKeyPairSync('ed25519');
const base = { commitSha: 'a'.repeat(40), sealHash: 'b'.repeat(64), seq: 1, decision: 'ok', timestamp: '2026-12-29T11:55:00.000Z' };
const signed = (overrides = {}) => build({ ...base, ...overrides }, keys.privateKey);
const options = { publicKey: keys.publicKey };

test('builds and verifies canonical CustodyLedger v1 with real Ed25519', () => {
  const ledger = signed();
  assert.equal(VERSION, 'CustodyLedger v1');
  assert.match(ledger.ledgerId, /^[a-f0-9]{64}$/);
  assert.match(ledger.custodyHash, /^[a-f0-9]{64}$/);
  assert.ok(canonicalPayload(ledger).toString('utf8').startsWith('{"version":"CustodyLedger v1"'));
  const result = verify(ledger, options);
  assert.equal(result.decision, 'ok');
  assert.equal(result.exitCode, 0);
  assert.equal(result.seq, 1);
  assert.equal(crypto.verify(null, canonicalPayload(ledger), keys.publicKey, Buffer.from(ledger.signature, 'base64')), true);
});
test('returns hold only for a validly signed hold ledger', () => {
  const result = verify(signed({ decision: 'hold' }), options);
  assert.equal(result.decision, 'hold');
  assert.equal(result.exitCode, 1);
});
test('rejects zero, negative, fractional, unsafe and missing sequence values', () => {
  for (const seq of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, undefined]) {
    assert.throws(() => build({ ...base, seq }, keys.privateKey), /custody_ledger_metadata_invalid/);
  }
  const missing = signed(); delete missing.seq;
  assert.equal(verify(missing, options).exitCode, 2);
});
test('rejects missing or malformed commit and hashes, decision, and timestamp', () => {
  for (const overrides of [{ commitSha: '' }, { commitSha: 'bad' }, { sealHash: '' }, { sealHash: 'bad' },
    { decision: 'unknown' }, { timestamp: 'not-a-date' }]) {
    assert.throws(() => signed(overrides), /custody_ledger_metadata_invalid/);
  }
  const noSeal = signed(); delete noSeal.sealHash;
  const noCustody = signed(); delete noCustody.custodyHash;
  assert.equal(verify(noSeal, options).exitCode, 2);
  assert.equal(verify(noCustody, options).exitCode, 2);
});
test('rejects tampering, wrong keys, extra fields, malformed signatures and non-Ed25519 keys', () => {
  const changed = signed(); changed.sealHash = 'c'.repeat(64);
  assert.equal(verify(changed, options).exitCode, 2);
  const wrong = crypto.generateKeyPairSync('ed25519');
  assert.equal(verify(signed(), { publicKey: wrong.publicKey }).exitCode, 2);
  assert.equal(verify({ ...signed(), extra: true }, options).exitCode, 2);
  const malformed = signed(); malformed.signature = 'not-base64';
  assert.equal(verify(malformed, options).exitCode, 2);
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => build(base, rsa.privateKey), /private_key_must_be_ed25519/);
});
test('rejects custody hash and ledger identity mismatches', () => {
  const badHash = signed(); badHash.custodyHash = 'f'.repeat(64);
  assert.equal(verify(badHash, options).reason, 'custody_ledger_hash_mismatch');
  const badId = signed(); badId.ledgerId = 'f'.repeat(64);
  assert.equal(verify(badId, options).reason, 'custody_ledger_id_mismatch');
  const noSignature = signed(); delete noSignature.signature;
  assert.equal(verify(noSignature, options).exitCode, 2);
  assert.equal(verify(signed()).exitCode, 2);
});
test('canonical hashing is independent of object key order', () => {
  assert.equal(canonical({ z: 1, a: { y: 2, x: 3 } }), canonical({ a: { x: 3, y: 2 }, z: 1 }));
});
test('CLI exits 0 for ok, 1 for hold, and 2 for invalid signature or input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'custody-ledger-'));
  try {
    const input = path.join(dir, 'ledger.json');
    const key = path.join(dir, 'public.pem');
    fs.writeFileSync(key, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const cli = path.resolve(__dirname, 'custody.cjs');
    const run = value => {
      fs.writeFileSync(input, JSON.stringify(value));
      return spawnSync(process.execPath, [cli, input, key], { encoding: 'utf8' });
    };
    assert.equal(run(signed()).status, 0);
    assert.equal(run(signed({ decision: 'hold' })).status, 1);
    const invalid = signed(); invalid.signature = 'bad';
    assert.equal(run(invalid).status, 2);
    fs.writeFileSync(input, '{invalid');
    assert.equal(spawnSync(process.execPath, [cli, input, key], { encoding: 'utf8' }).status, 2);
    assert.equal(spawnSync(process.execPath, [cli, input], { encoding: 'utf8', env: { ...process.env, CUSTODY_LEDGER_PUBLIC_KEY: '' } }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
