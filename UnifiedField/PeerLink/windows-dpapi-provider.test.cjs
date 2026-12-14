'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createWindowsDpapiProvider } = require('./windows-dpapi-provider.cjs');
const { PeerLinkKeyRegistry } = require('./peerlink-key-registry.cjs');
const { PeerLinkTaskSigner } = require('./peerlink-task-signer.cjs');
const { signArchiveFile, verifyArchiveFile } = require('../../tools/archive-attestation-cli.cjs');
const { verifySignedPacket, FileChainStore } = require('../QuantumLab/signed-packet-auth.cjs');

test('Windows DPAPI CurrentUser protects durable Ed25519 key custody and rotation', {
  skip: process.platform !== 'win32'
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dpapi-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const provider = createWindowsDpapiProvider({ keyDirectory: path.join(dir, 'os-keys') });
  const registry = new PeerLinkKeyRegistry({ filePath: path.join(dir, 'trust.json'), custodyProvider: provider });
  t.after(() => registry.close());
  const first = await registry.rotate({ senderId: 'controller', chainId: 'peerlink' });
  const packet = registry.signPacket({
    senderId: 'controller', chainId: 'peerlink', seq: 1, prevHash: null,
    payload: { task: { task_id: 'dpapi-test' } }, issuedAt: Date.now()
  });
  const replayStore = new FileChainStore({ filePath: path.join(dir, 'replay-chain.jsonl') });
  assert.equal((await verifySignedPacket({ packet, keyring: registry.keyring(), store: replayStore })).ok, true);
  replayStore.close();
  const keyFiles = fs.readdirSync(path.join(dir, 'os-keys'));
  assert.equal(keyFiles.length, 1);
  const encrypted = fs.readFileSync(path.join(dir, 'os-keys', keyFiles[0]));
  assert.equal(encrypted.includes(Buffer.from('PRIVATE KEY')), false);
  const signer = new PeerLinkTaskSigner({
    registry, senderId: 'controller', chainId: 'peerlink',
    statePath: path.join(dir, 'outbound-state.json')
  });
  const task = { task_id: 'dpapi-task-1', idempotency_key: 'dpapi-idempotency-01',
    type: 'inference.chat', payload: { messages: [{ role: 'user', content: 'DPAPI signed task' }] } };
  const signedTask = signer.signTaskPacket(task);
  const outboundReplay = new FileChainStore({ filePath: path.join(dir, 'outbound-replay.jsonl') });
  assert.equal((await verifySignedPacket({ packet: signedTask, keyring: registry.keyring(), store: outboundReplay })).ok, true);
  outboundReplay.close();
  assert.equal(signer.acknowledge(signedTask), true);
  signer.close();
  const second = await registry.rotate({ senderId: 'controller', chainId: 'peerlink' });
  assert.equal(second.epoch, first.epoch + 1);
  assert.equal(fs.readdirSync(path.join(dir, 'os-keys')).length, 1);
  assert.equal(await registry.revoke({ senderId: 'controller', keyId: second.keyId }), true);
  assert.equal(fs.readdirSync(path.join(dir, 'os-keys')).length, 0);
});
