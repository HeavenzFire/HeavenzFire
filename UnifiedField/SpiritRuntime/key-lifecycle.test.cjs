'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TransactionalStore } = require('./transactional-store.cjs');
const { canonicalJson } = require('../NativeCore/canonical.cjs');
const { KeyLifecycle, keyId } = require('./key-lifecycle.cjs');
const { createAuditLedger } = require('../LocalOrchestrator/audit-ledger.cjs');

const pair = () => {
  const k = crypto.generateKeyPairSync('ed25519');
  return { publicKeyPem: k.publicKey.export({ type: 'spki', format: 'pem' }), privateKeyPem: k.privateKey.export({ type: 'pkcs8', format: 'pem' }) };
};
const sign = (payload, privateKeyPem) => crypto.sign(null, Buffer.from(canonicalJson(payload)), crypto.createPrivateKey(privateKeyPem)).toString('base64');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hf-key-life-'));

test('scheduled rotation keeps staged key inactive, overlaps both keys, then retires old key', () => {
  const dir = temp(), storePath = path.join(dir, 'keys'), authority = pair(), old = pair(), next = pair();
  let now = Date.parse('2026-12-29T00:00:00.000Z');
  const store = new TransactionalStore(storePath, { compactEvery: 0 });
  const keys = new KeyLifecycle({ store, authorityPublicKeyPem: authority.publicKeyPem, clock: () => now, overlapMs: 250 });
  try {
    keys.enroll('service-a', old.publicKeyPem, authority.privateKeyPem);
    const oldId = keyId(old.publicKeyPem), newId = keyId(next.publicKeyPem);
    const payload = { action: 'commit', revision: 7 };
    const oldSig = sign(payload, old.privateKeyPem), newSig = sign(payload, next.privateKeyPem);
    keys.scheduleRotation({ principalId: 'service-a', oldKeyId: oldId, newPublicKeyPem: next.publicKeyPem, activateAt: new Date(now + 100).toISOString(), overlapMs: 250, authorityPrivateKeyPem: authority.privateKeyPem });
    assert.equal(keys.getKey(oldId).state, 'ACTIVE');
    assert.equal(keys.verify({ keyId: newId, payload, signature: newSig }).reason, 'KEY_NOT_ACTIVE');
    assert.equal(keys.verify({ keyId: oldId, payload, signature: oldSig }).valid, true);
    now += 100;
    assert.equal(keys.activateDue(authority.privateKeyPem).length, 1);
    assert.equal(keys.getKey(oldId).state, 'ROTATING');
    assert.equal(keys.getKey(newId).state, 'ACTIVE');
    assert.equal(keys.verify({ keyId: oldId, payload, signature: oldSig }).valid, true);
    assert.equal(keys.verify({ keyId: newId, payload, signature: newSig }).valid, true);
    now += 251;
    assert.equal(keys.retireDue(authority.privateKeyPem).length, 1);
    assert.equal(keys.getKey(oldId).state, 'RETIRED');
    assert.equal(keys.verify({ keyId: oldId, payload, signature: oldSig }).reason, 'KEY_RETIRED');
    assert.equal(keys.verify({ keyId: newId, payload, signature: newSig }).valid, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('emergency revocation propagates through shared local WAL in under 100ms', () => {
  const dir = temp(), storePath = path.join(dir, 'keys'), authority = pair(), subject = pair();
  const store = new TransactionalStore(storePath, { compactEvery: 0 });
  const writer = new KeyLifecycle({ store, authorityPublicKeyPem: authority.publicKeyPem });
  const reader = new KeyLifecycle({ store: new TransactionalStore(storePath, { compactEvery: 0 }), authorityPublicKeyPem: authority.publicKeyPem });
  try {
    writer.enroll('service-b', subject.publicKeyPem, authority.privateKeyPem);
    const id = keyId(subject.publicKeyPem), payload = { op: 'read' }, signature = sign(payload, subject.privateKeyPem);
    assert.equal(reader.verify({ keyId: id, payload, signature }).valid, true);
    const start = process.hrtime.bigint();
    writer.emergencyRevoke(id, 'incident response', authority.privateKeyPem);
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    assert.ok(elapsedMs < 100, 'local revoke took ' + elapsedMs + 'ms');
    assert.equal(reader.verify({ keyId: id, payload, signature }).reason, 'KEY_REVOKED');
    assert.equal(writer.getKey(id).state, 'REVOKED');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('tampered signed event is rejected and deterministic replay reproduces lifecycle state', () => {
  const dir = temp(), storePath = path.join(dir, 'keys'), authority = pair(), a = pair(), b = pair();
  const store = new TransactionalStore(storePath, { compactEvery: 0 });
  const first = new KeyLifecycle({ store, authorityPublicKeyPem: authority.publicKeyPem });
  try {
    first.enroll('service-c', a.publicKeyPem, authority.privateKeyPem);
    const id = keyId(a.publicKeyPem);
    first.scheduleRotation({ principalId: 'service-c', oldKeyId: id, newPublicKeyPem: b.publicKeyPem, activateAt: new Date(Date.now() + 60000).toISOString(), overlapMs: 500, authorityPrivateKeyPem: authority.privateKeyPem });
    const replay = new KeyLifecycle({ store: new TransactionalStore(storePath, { compactEvery: 0 }), authorityPublicKeyPem: authority.publicKeyPem });
    assert.deepEqual([...replay.keys.entries()], [...first.keys.entries()]);
    const rowKey = 'key-event:' + String(store.lastSequence).padStart(16, '0');
    const event = store.get(rowKey);
    store.commit([{ type: 'set', key: rowKey, value: { ...event, payload: { ...event.payload, principalId: 'tampered' } } }]);
    assert.throws(() => new KeyLifecycle({ store: new TransactionalStore(storePath, { compactEvery: 0 }), authorityPublicKeyPem: authority.publicKeyPem }), /KEY_EVENT_SIGNATURE_OR_CHAIN_INVALID/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('custody adapter encrypts private keys and rejects wrong passphrase or modified ciphertext', () => {
  const dir = temp(), file = path.join(dir, 'custody.bin'), authority = pair();
  const keys = new KeyLifecycle({ store: new TransactionalStore(path.join(dir, 'keys'), { compactEvery: 0 }), authorityPublicKeyPem: authority.publicKeyPem });
  try {
    keys.custodyPrivateKey(authority.privateKeyPem, file, 'correct horse battery staple');
    const unlocked = keys.unlockCustodiedKey(file, 'correct horse battery staple');
    assert.equal(crypto.createPrivateKey(unlocked).asymmetricKeyType, 'ed25519');
    assert.throws(() => keys.unlockCustodiedKey(file, 'incorrect passphrase'));
    const envelope = JSON.parse(fs.readFileSync(file, 'utf8'));
    const bytes = Buffer.from(envelope.ciphertext, 'base64'); bytes[0] ^= 1; envelope.ciphertext = bytes.toString('base64');
    fs.writeFileSync(file, JSON.stringify(envelope));
    assert.throws(() => keys.unlockCustodiedKey(file, 'correct horse battery staple'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('authority signatures, key identity and lifecycle state are enforced', () => {
  const dir = temp(), authority = pair(), wrongAuthority = pair(), subject = pair();
  const keys = new KeyLifecycle({ store: new TransactionalStore(path.join(dir, 'keys'), { compactEvery: 0 }), authorityPublicKeyPem: authority.publicKeyPem });
  try {
    assert.throws(() => keys.enroll('service-d', subject.publicKeyPem, wrongAuthority.privateKeyPem), /ROTATION_AUTHORITY_KEY_MISMATCH/);
    assert.throws(() => keys.enroll('service-d', subject.publicKeyPem, 'not-a-private-key'));
    assert.deepEqual(KeyLifecycle.states(), ['ACTIVE', 'ROTATING', 'RETIRED', 'REVOKED']);
    assert.equal(keys.verify({ keyId: 'missing', payload: {}, signature: '' }).reason, 'KEY_UNKNOWN');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('rotation and revocation events are mirrored into the immutable signed audit ledger', () => {
  const dir = temp(), authority = pair(), old = pair(), next = pair();
  let now = Date.now();
  const audit = createAuditLedger({ filePath: path.join(dir, 'audit.wal'), privateKey: authority.privateKeyPem, publicKey: authority.publicKeyPem, compactRecords: 100 });
  const keys = new KeyLifecycle({ store: new TransactionalStore(path.join(dir, 'keys'), { compactEvery: 0 }), authorityPublicKeyPem: authority.publicKeyPem, auditLedger: audit, clock: () => now, overlapMs: 20 });
  try {
    keys.enroll('service-audit', old.publicKeyPem, authority.privateKeyPem);
    const oldId = keyId(old.publicKeyPem);
    keys.scheduleRotation({ principalId: 'service-audit', oldKeyId: oldId, newPublicKeyPem: next.publicKeyPem, activateAt: new Date(now + 5).toISOString(), overlapMs: 20, authorityPrivateKeyPem: authority.privateKeyPem });
    now += 5;
    keys.activateDue(authority.privateKeyPem);
    keys.emergencyRevoke(keyId(next.publicKeyPem), 'audit integration test', authority.privateKeyPem);
    const proof = audit.exportProof();
    assert.equal(proof.verification.valid, true);
    assert.deepEqual(proof.entries.map(x => x.action), [
      'identity.key.enrolled', 'identity.key.rotation.scheduled',
      'identity.key.rotation.activated', 'identity.key.revoked'
    ]);
    assert.ok(proof.entries.every(x => /^[0-9a-f]{64}$/.test(x.payloadHash)));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
