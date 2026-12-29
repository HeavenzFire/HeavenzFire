'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const receipt = require('../../src/core/signed-release-receipt.js');
const { main } = require('./signed-release-receipt.cjs');
function fixture() {
  const pair = crypto.generateKeyPairSync('ed25519');
  const metadata = { repository: 'HeavenzFire/HeavenzFire', releaseId: 'release-2026.12.29',
    sourceCommit: '71d682739523a60e861b55db0f308766829fbcb3', createdAt: 1800000000000 };
  const releaseSet = { repository: metadata.repository, entries: [{ path: 'dist/app.js', sha256: 'a'.repeat(64) }] };
  const consumptionLedger = { repository: metadata.repository, headHash: 'b'.repeat(64), entryCount: 2 };
  const signed = receipt.build(metadata, releaseSet, consumptionLedger, pair.privateKey);
  return { pair, metadata, releaseSet, consumptionLedger, signed };
}
test('builds canonical SHA-256 artifact bindings and real Ed25519 signature', () => {
  const f = fixture();
  assert.equal(receipt.sha256({ z: 1, a: 2 }), receipt.sha256({ a: 2, z: 1 }));
  assert.equal(receipt.verify(f.signed, { publicKey: f.pair.publicKey, ...f.metadata,
    releaseSet: f.releaseSet, consumptionLedger: f.consumptionLedger }).exitCode, 0);
});
test('rejects tampered artifacts, signatures, and wrong signing keys', () => {
  const f = fixture();
  assert.equal(receipt.verify(f.signed, { publicKey: f.pair.publicKey, ...f.metadata,
    releaseSet: { ...f.releaseSet, entries: [] }, consumptionLedger: f.consumptionLedger }).exitCode, 1);
  const changed = structuredClone(f.signed); changed.payload.releaseId = 'other';
  assert.equal(receipt.verify(changed, { publicKey: f.pair.publicKey, ...f.metadata,
    releaseSet: f.releaseSet, consumptionLedger: f.consumptionLedger }).exitCode, 1);
  assert.equal(receipt.verify(f.signed, { publicKey: crypto.generateKeyPairSync('ed25519').publicKey,
    ...f.metadata, releaseSet: f.releaseSet, consumptionLedger: f.consumptionLedger }).exitCode, 2);
});
test('rejects non-canonical values and non-Ed25519 keys', () => {
  assert.throws(() => receipt.canonical({ value: undefined }), /property_invalid/);
  assert.throws(() => receipt.canonical([, 1]), /sparse_or_accessor_array/);
  assert.throws(() => receipt.build({ repository: 'x/y', releaseId: 'r', sourceCommit: 'a'.repeat(40), createdAt: 1 },
    { repository: 'x/y' }, { repository: 'x/y' }, crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey),
  /ed25519/);
});
test('CLI build is create-only and verify returns exit codes 0, 1, and 2', t => {
  const f = fixture(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-release-receipt-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, value) => { const file = path.join(dir, name); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)); return file; };
  const meta = write('metadata.json', f.metadata), set = write('release-set.json', f.releaseSet);
  const ledger = write('ledger.json', f.consumptionLedger), priv = write('private.pem', f.pair.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  const pub = write('public.pem', f.pair.publicKey.export({ type: 'spki', format: 'pem' })), out = path.join(dir, 'receipt.json');
  assert.equal(main(['build', meta, set, ledger, priv, out]), 0);
  assert.equal(main(['verify', out, pub, meta, set, ledger]), 0);
  const wrong = write('wrong.json', { ...f.metadata, releaseId: 'other' });
  assert.equal(main(['verify', out, pub, wrong, set, ledger]), 1);
  assert.equal(main(['verify', out, pub, meta, set]), 2);
  assert.equal(main(['build', meta, set, ledger, priv, out]), 2);
});
