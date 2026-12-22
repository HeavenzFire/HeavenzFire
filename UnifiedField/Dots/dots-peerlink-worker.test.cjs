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

test('PeerLink worker does not accept a late success after cancellation', async t => {
  const { core, privateKey } = setup(t);
  const task = core.createTask({
    title: 'Late inference result', type: 'inference',
    input: { agent: { id: 'reviewer', objective: 'Review supplied evidence' }, goal: 'Check late cancellation.' }
  });
  approve(core, task, privateKey);
  let resolveInference;
  const worker = createDotsPeerLinkWorker({
    core, peerLinkToken: TOKEN,
    invokePeerLinkRuntime: async () => new Promise(resolve => { resolveInference = resolve; })
  });
  const controller = new AbortController();
  const pending = worker.runOnce({ signal: controller.signal });
  for (let i = 0; i < 50 && !resolveInference; i += 1) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(typeof resolveInference, 'function');
  controller.abort();
  resolveInference({ state: 'completed', output: 'Too late to accept.', model: 'local-model' });
  const result = await pending;
  assert.equal(result.status, 'cancelled');
  assert.equal(core.listTasks()[0].status, 'cancelled');
  assert.equal(core.listTasks()[0].result, null);
});

test('PeerLink worker timeout fails the fenced task without claiming completion', async t => {
  const { core, privateKey } = setup(t);
  const task = core.createTask({
    title: 'Timed-out inference', type: 'inference',
    input: { agent: { id: 'reviewer', objective: 'Review supplied evidence' }, goal: 'Check timeout behavior.' }
  });
  approve(core, task, privateKey);
  const worker = createDotsPeerLinkWorker({
    core, peerLinkToken: TOKEN,
    invokePeerLinkRuntime: async () => { throw Object.assign(new Error('timeout'), { code: 'peerlink_timeout' }); }
  });
  const result = await worker.runOnce();
  assert.equal(result.status, 'failed');
  assert.equal(core.listTasks()[0].status, 'failed');
  assert.equal(core.listTasks()[0].error, 'peerlink_timeout');
});

test('PeerLink worker propagates cooperative cancellation and never records success', async t => {
  const { core, privateKey } = setup(t);
  const task = core.createTask({
    title: 'Cancelled inference', type: 'inference',
    input: { agent: { id: 'reviewer', objective: 'Review supplied evidence' }, goal: 'Check cancellation behavior.' }
  });
  approve(core, task, privateKey);
  let receivedSignal = false;
  const worker = createDotsPeerLinkWorker({
    core, peerLinkToken: TOKEN,
    invokePeerLinkRuntime: async ({ signal }) => new Promise((resolve, reject) => {
      receivedSignal = Boolean(signal);
      signal.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { code: 'peerlink_cancelled' })), { once: true });
    })
  });
  const controller = new AbortController();
  const pending = worker.runOnce({ signal: controller.signal });
  await new Promise(resolve => setTimeout(resolve, 10));
  controller.abort();
  const result = await pending;
  assert.equal(receivedSignal, true);
  assert.equal(result.status, 'cancelled');
  assert.equal(core.listTasks()[0].status, 'cancelled');
  assert.equal(core.listTasks()[0].error, null);
});

