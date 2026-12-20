'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { PeerLinkKeyRegistry, PeerLinkTrustStore } = require('./peerlink-key-registry.cjs');
const { generateEd25519KeyPair, createSignedPacket, verifySignedPacket, InMemoryChainStore } = require('../QuantumLab/signed-packet-auth.cjs');

function fakeCustody() {
  const keys = new Map();
  return {
    keys,
    async createKeyPair() {
      const pair = generateEd25519KeyPair();
      const handle = 'opaque-' + crypto.randomUUID();
      keys.set(handle, crypto.createPrivateKey(pair.privateKey));
      return { publicKey: pair.publicKey, keyHandle: handle };
    },
    sign(handle, bytes) {
      const key = keys.get(handle);
      if (!key) throw new Error('custody_key_handle_not_found');
      return crypto.sign(null, bytes, key);
    },
    async destroy(handle) { keys.delete(handle); }
  };
}

function tempPath(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-peerlink-keys-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'trusted-keys.json');
}

test('key registry requires an explicit persistent custody provider', t => {
  assert.throws(() => new PeerLinkKeyRegistry({ filePath: tempPath(t) }), /persistent_key_custody_provider_required/);
});

test('key registry rotates epochs, signs packets through opaque handles, and revokes old keys', async t => {
  const filePath = tempPath(t);
  const custody = fakeCustody();
  const registry = new PeerLinkKeyRegistry({ filePath, custodyProvider: custody });
  t.after(() => registry.close());
  const first = await registry.rotate({ senderId: 'controller-main', chainId: 'peerlink-controller' });
  const firstPacket = registry.signPacket({
    senderId: first.senderId, chainId: first.chainId, seq: 1, prevHash: null,
    payload: { task: { task_id: 'task-1' } }, issuedAt: Date.now()
  });
  const store = new InMemoryChainStore();
  assert.equal((await verifySignedPacket({ packet: firstPacket, keyring: registry.keyring(), store })).ok, true);
  assert.equal(fs.readFileSync(filePath, 'utf8').includes('PRIVATE KEY'), false);
  assert.equal(JSON.parse(fs.readFileSync(filePath, 'utf8')).records[0].publicKey, first.publicKey);

  const second = await registry.rotate({ senderId: first.senderId, chainId: first.chainId });
  assert.equal(second.epoch, first.epoch + 1);
  assert.equal(custody.keys.has('missing'), false);
  assert.equal(custody.keys.size, 1);
  assert.equal((await verifySignedPacket({ packet: firstPacket, keyring: registry.keyring(), store: new InMemoryChainStore() })).reason,
    'sender_key_untrusted_or_revoked');

  const secondPacket = registry.signPacket({
    senderId: second.senderId, chainId: second.chainId, seq: 1, prevHash: null,
    payload: { task: { task_id: 'task-2' } }, issuedAt: Date.now()
  });
  assert.equal((await verifySignedPacket({ packet: secondPacket, keyring: registry.keyring(), store })).ok, true);
  assert.equal(await registry.revoke({ senderId: second.senderId, keyId: second.keyId }), true);
  assert.equal(custody.keys.size, 0);
  assert.equal((await verifySignedPacket({ packet: secondPacket, keyring: registry.keyring(), store: new InMemoryChainStore() })).reason,
    'sender_key_untrusted_or_revoked');
});

test('key registry reloads durable public trust state and rejects concurrent writers', async t => {
  const filePath = tempPath(t);
  const custody = fakeCustody();
  const first = new PeerLinkKeyRegistry({ filePath, custodyProvider: custody });
  const key = await first.rotate({ senderId: 'worker-a', chainId: 'chain-a' });
  assert.throws(() => new PeerLinkKeyRegistry({ filePath, custodyProvider: custody }), /EEXIST/);
  first.close();
  const restored = new PeerLinkKeyRegistry({ filePath, custodyProvider: custody });
  t.after(() => restored.close());
  assert.equal(restored.keyring()[JSON.stringify(['worker-a', key.keyId])].publicKey, key.publicKey);
});

test('key registry fails closed on checksum tampering and incomplete files', async t => {
  const filePath = tempPath(t);
  const custody = fakeCustody();
  const registry = new PeerLinkKeyRegistry({ filePath, custodyProvider: custody });
  await registry.rotate({ senderId: 'worker-a', chainId: 'chain-a' });
  registry.close();
  const original = fs.readFileSync(filePath, 'utf8');
  fs.writeFileSync(filePath, original.replace('worker-a', 'worker-b'), { mode: 0o600 });
  assert.throws(() => new PeerLinkKeyRegistry({ filePath, custodyProvider: custody }), /key_registry_integrity_failure/);
  fs.writeFileSync(filePath, original.trimEnd(), { mode: 0o600 });
  assert.throws(() => new PeerLinkKeyRegistry({ filePath, custodyProvider: custody }), /key_registry_incomplete_file/);
});


test('read-only hub trust store reloads rotations and revocations without private handles', async t => {
  const filePath = tempPath(t);
  const custody = fakeCustody();
  const registry = new PeerLinkKeyRegistry({ filePath, custodyProvider: custody });
  const first = await registry.rotate({ senderId: 'controller', chainId: 'peerlink' });
  const trust = new PeerLinkTrustStore({ filePath });
  assert.equal(trust.keyring()[JSON.stringify(['controller', first.keyId])].revoked, false);
  const second = await registry.rotate({ senderId: 'controller', chainId: 'peerlink' });
  const refreshed = trust.keyring();
  assert.equal(refreshed[JSON.stringify(['controller', first.keyId])].revoked, true);
  assert.equal(refreshed[JSON.stringify(['controller', second.keyId])].revoked, false);
  await registry.revoke({ senderId: 'controller', keyId: second.keyId });
  assert.equal(trust.keyring()[JSON.stringify(['controller', second.keyId])].revoked, true);
  registry.close();
});
