'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { PeerLinkKeyRegistry } = require('./peerlink-key-registry.cjs');
const { PeerLinkTaskSigner } = require('./peerlink-task-signer.cjs');
const { generateEd25519KeyPair, verifySignedPacket, InMemoryChainStore } = require('../QuantumLab/signed-packet-auth.cjs');

function fakeCustody() {
  const keys = new Map();
  return {
    async createKeyPair() {
      const pair = generateEd25519KeyPair(), handle = crypto.randomUUID();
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

test('task signer durably sequences, retries identical pending packet, and stores no prompt text', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-task-signer-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const registry = new PeerLinkKeyRegistry({ filePath: path.join(dir, 'trust.json'), custodyProvider: fakeCustody() });
  t.after(() => registry.close());
  await registry.rotate({ senderId: 'controller', chainId: 'peerlink' });
  const statePath = path.join(dir, 'outbound.json');
  const task = { task_id: 'task-1', idempotency_key: 'idem-key-0001', type: 'inference.chat',
    payload: { messages: [{ role: 'user', content: 'private prompt text' }] } };
  const signer = new PeerLinkTaskSigner({ registry, senderId: 'controller', chainId: 'peerlink', statePath });
  const first = signer.signTaskPacket(task);
  signer.close();
  const stateFile = fs.readFileSync(statePath, 'utf8');
  assert.equal(stateFile.includes('private prompt text'), false);
  const retrySigner = new PeerLinkTaskSigner({ registry, senderId: 'controller', chainId: 'peerlink', statePath });
  const retry = retrySigner.signTaskPacket(task);
  assert.equal(retry.packet_hash, first.packet_hash);
  assert.throws(() => retrySigner.signTaskPacket({ ...task, task_id: 'different-task' }), /previous_signed_task_pending_acknowledgement/);
  const store = new InMemoryChainStore();
  assert.equal((await verifySignedPacket({ packet: retry, keyring: registry.keyring(), store })).ok, true);
  assert.equal(retrySigner.acknowledge(retry), true);
  const next = retrySigner.signTaskPacket({ ...task, task_id: 'task-2', idempotency_key: 'idem-key-0002' });
  assert.equal(next.seq, 2);
  assert.equal(next.prev_hash, first.packet_hash);
  assert.equal((await verifySignedPacket({ packet: next, keyring: registry.keyring(), store })).ok, true);
  assert.equal(retrySigner.acknowledge(next), true);
  retrySigner.close();
});

test('task signer refuses unresolved pending packets across key rotation', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-task-signer-rotation-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const registry = new PeerLinkKeyRegistry({ filePath: path.join(dir, 'trust.json'), custodyProvider: fakeCustody() });
  t.after(() => registry.close());
  await registry.rotate({ senderId: 'controller', chainId: 'peerlink' });
  const signer = new PeerLinkTaskSigner({ registry, senderId: 'controller', chainId: 'peerlink', statePath: path.join(dir, 'outbound.json') });
  signer.signTaskPacket({ task_id: 'task-1', idempotency_key: 'idem-key-0001', type: 'inference.chat', payload: {} });
  await registry.rotate({ senderId: 'controller', chainId: 'peerlink' });
  assert.throws(() => signer.signTaskPacket({ task_id: 'task-1', idempotency_key: 'idem-key-0001', type: 'inference.chat', payload: {} }),
    /pending_packet_from_previous_epoch_requires_operator_resolution/);
  signer.close();
});
