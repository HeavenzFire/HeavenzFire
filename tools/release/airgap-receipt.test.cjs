'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { VERSION, canonicalPayload, build, verify } = require('../../src/core/airgap-receipt.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  anchorHash: 'b'.repeat(64),
  bundleHash: 'c'.repeat(64),
  decision: 'accept',
  timestamp: '2026-12-29T11:45:00.000Z'
};
const signed = (overrides = {}) => build({ ...base, ...overrides }, keys.privateKey);
const options = { publicKey: keys.publicKey };

test('builds and verifies canonical AirgapReceipt v1 with real Ed25519', () => {
  const receipt = signed();
  assert.equal(VERSION, 'AirgapReceipt v1');
  assert.match(receipt.receiptId, /^[a-f0-9]{64}$/);
  assert.ok(canonicalPayload(receipt).toString('utf8').startsWith('{"version":"AirgapReceipt v1"'));
  const result = verify(receipt, options);
  assert.equal(result.decision, 'accept');
  assert.equal(result.exitCode, 0);
  assert.equal(result.anchorHash, base.anchorHash);
  assert.equal(result.bundleHash, base.bundleHash);
  assert.equal(crypto.verify(null, canonicalPayload(receipt), keys.publicKey, Buffer.from(receipt.signature, 'base64')), true);
});

test('returns hold only for a validly signed hold receipt', () => {
  const result = verify(signed({ decision: 'hold' }), options);
  assert.equal(result.decision, 'hold');
  assert.equal(result.exitCode, 1);
});

test('rejects missing and malformed commit, anchor hash, bundle hash, decision, and timestamp', () => {
  for (const overrides of [
    { commitSha: '' }, { commitSha: 'bad' },
    { anchorHash: '' }, { anchorHash: 'bad' },
    { bundleHash: '' }, { bundleHash: 'bad' },
    { decision: 'unknown' }, { timestamp: 'not-a-date' }
  ]) assert.throws(() => signed(overrides), /airgap_receipt_metadata_invalid/);
});

test('rejects missing hashes and signatures during verification', () => {
  const noAnchor = signed();
  delete noAnchor.anchorHash;
  assert.equal(verify(noAnchor, options).exitCode, 2);
  const noBundle = signed();
  delete noBundle.bundleHash;
  assert.equal(verify(noBundle, options).exitCode, 2);
  const noSignature = signed();
  delete noSignature.signature;
  assert.equal(verify(noSignature, options).exitCode, 2);
});

test('rejects tampering, wrong keys, extra fields, and invalid schema', () => {
  const changed = signed();
  changed.bundleHash = 'd'.repeat(64);
  assert.equal(verify(changed, options).exitCode, 2);
  const wrong = crypto.generateKeyPairSync('ed25519');
  assert.equal(verify(signed(), { publicKey: wrong.publicKey }).exitCode, 2);
  assert.equal(verify({ ...signed(), extra: true }, options).exitCode, 2);
  assert.equal(verify(null, options).exitCode, 2);
  const malformed = signed();
  malformed.signature = 'not-base64';
  assert.equal(verify(malformed, options).exitCode, 2);
});

test('rejects receipt identity mismatch and non-Ed25519 signing keys', () => {
  const receipt = signed();
  receipt.receiptId = 'f'.repeat(64);
  assert.equal(verify(receipt, options).reason, 'airgap_receipt_hash_mismatch');
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => build(base, rsa.privateKey), /private_key_must_be_ed25519/);
});

test('canonical hashing is independent of object key order', () => {
  assert.equal(
    require('../../src/core/airgap-receipt.js').canonical({ z: 1, a: { y: 2, x: 3 } }),
    require('../../src/core/airgap-receipt.js').canonical({ a: { x: 3, y: 2 }, z: 1 })
  );
});

test('CLI exits 0 for accept, 1 for hold, and 2 for invalid signature or input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'airgap-handoff-receipt-'));
  try {
    const input = path.join(dir, 'receipt.json');
    const key = path.join(dir, 'public.pem');
    fs.writeFileSync(key, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const cli = path.resolve(__dirname, 'airgap.cjs');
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
      encoding: 'utf8', env: { ...process.env, AIRGAP_HANDOFF_RECEIPT_PUBLIC_KEY: '' }
    }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
