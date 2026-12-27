'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createDotsCore, canonicalJson } = require('./dots-core.cjs');
const { createDotsPeerLinkWorker } = require('./dots-peerlink-worker.cjs');

const TOKEN = 'peerlink-adapter-test-' + 'x'.repeat(40);

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-dots-peerlink-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), leaseMs: 300000, ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }) });
  t.after(() => { core.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { core, privateKey: owner.privateKey };
}

function approve(core, task, privateKey) {
  const approval = { approvedBy: 'local-owner', reason: 'Explicitly approved PeerLink inference task', issuedAt: Date.now(), expiresAt: Date.now() + 60000 };
  approval.signature = crypto.sign(null, Buffer.from(canonicalJson(core.approvalPayload(task.id, approval))), privateKey).toString('base64');
  core.approveTask(task.id, approval);
}

test('PeerLink worker claims only inference tasks and records completion', async t => {
  const { core, privateKey } = setup(t);
  const review = core.createTask({ title: 'Keep queued', type: 'review', input: {} });
  const inference = core.createTask({
    title: 'Ask a bounded specialist', type: 'inference',
    input: { agent: { id: 'reviewer', objective: 'Review supplied evidence' }, goal: 'Identify missing evidence.' }
  });
  approve(core, review, privateKey);
  approve(core, inference, privateKey);
  let invoked;
  const worker = createDotsPeerLinkWorker({
    core, peerLinkToken: TOKEN,
    invokePeerLinkRuntime: async args => { invoked = args; return { state: 'completed', output: 'Evidence gaps identified.', model: 'local-model', peerId: 'peer-a' }; }
  });
  const result = await worker.runOnce();
  assert.equal(result.status, 'completed');
  assert.equal(invoked.taskId, 'dots-' + inference.id);
  assert.equal(core.listTasks().find(task => task.id === inference.id).status, 'completed');
  assert.equal(core.listTasks().find(task => task.id === review.id).status, 'queued');
});

test('PeerLink worker records inference failures without claiming success', async t => {
  const { core, privateKey } = setup(t);
  const task = core.createTask({
    title: 'Fail closed inference', type: 'inference',
    input: { agent: { id: 'reviewer', objective: 'Review supplied evidence' }, goal: 'Check evidence.' }
  });
  approve(core, task, privateKey);
  const worker = createDotsPeerLinkWorker({ core, peerLinkToken: TOKEN, invokePeerLinkRuntime: async () => { throw new Error('peerlink_unavailable'); } });
  const result = await worker.runOnce();
  assert.equal(result.status, 'failed');
  assert.equal(core.listTasks()[0].status, 'failed');
  assert.equal(core.listTasks()[0].error, 'peerlink_unavailable');
});

test('PeerLink worker renews its fenced lease during long inference', async t => {
  const { core, privateKey } = setup(t);
  const task = core.createTask({
    title: 'Long-running inference', type: 'inference',
    input: { agent: { id: 'reviewer', objective: 'Review supplied evidence' }, goal: 'Check a longer-running request.' }
  });
  approve(core, task, privateKey);
  const worker = createDotsPeerLinkWorker({
    core, peerLinkToken: TOKEN, heartbeatIntervalMs: 5, leaseDurationMs: 300000,
    invokePeerLinkRuntime: async () => {
      await new Promise(resolve => setTimeout(resolve, 35));
      return { state: 'completed', output: 'Long-running review completed.', model: 'local-model', peerId: 'peer-a' };
    }
  });
  const result = await worker.runOnce();
  assert.equal(result.status, 'completed');
  assert.ok(result.leaseHeartbeats >= 1);
  assert.ok(core.listTasks()[0].result.leaseHeartbeats >= 1);
});

test('PeerLink worker refuses success after losing its lease heartbeat', async t => {
  const { core, privateKey } = setup(t);
  const task = core.createTask({
    title: 'Lease loss inference', type: 'inference',
    input: { agent: { id: 'reviewer', objective: 'Review supplied evidence' }, goal: 'Fail closed on lost lease.' }
  });
  approve(core, task, privateKey);
  const failingCore = Object.create(core);
  failingCore.heartbeatTask = () => { throw new Error('lease_not_owned'); };
  const worker = createDotsPeerLinkWorker({
    core: failingCore, peerLinkToken: TOKEN, heartbeatIntervalMs: 5, leaseDurationMs: 300000,
    invokePeerLinkRuntime: async () => {
      await new Promise(resolve => setTimeout(resolve, 35));
      return { state: 'completed', output: 'This result must not be accepted.', model: 'local-model', peerId: 'peer-a' };
    }
  });
  const result = await worker.runOnce();
  assert.equal(result.status, 'failed');
  assert.match(result.error, /dots_lease_heartbeat_failed:lease_not_owned/);
  assert.equal(core.listTasks()[0].status, 'failed');
});

test('PeerLink worker requires explicit token and valid task payload', async t => {
  const { core, privateKey } = setup(t);
  assert.throws(() => createDotsPeerLinkWorker({ core, peerLinkToken: 'weak' }), /at least 32 characters/);
  const task = core.createTask({ title: 'Invalid inference input', type: 'inference', input: {} });
  approve(core, task, privateKey);
  const worker = createDotsPeerLinkWorker({ core, peerLinkToken: TOKEN, invokePeerLinkRuntime: async () => { throw new Error('must_not_be_called'); } });
  const result = await worker.runOnce();
  assert.equal(result.status, 'failed');
  assert.match(result.error, /agent.id/);
});
