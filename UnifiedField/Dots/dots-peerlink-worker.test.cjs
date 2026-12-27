'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createDotsCore, canonicalJson } = require('./dots-core.cjs');
const { createDotsPeerLinkWorker } = require('./dots-peerlink-worker.cjs');
const { createDotsInferenceLedger } = require('./dots-inference-ledger.cjs');

const TOKEN = 'peerlink-adapter-test-' + 'x'.repeat(40);

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-dots-peerlink-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), leaseMs: 300000, ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }) });
  t.after(() => { core.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { core, privateKey: owner.privateKey, dir };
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
  const invoked = [];
  const worker = createDotsPeerLinkWorker({
    core, peerLinkToken: TOKEN,
    invokePeerLinkRuntime: async args => { invoked.push(args); return { state: 'completed', output: 'Evidence gaps identified.', model: 'local-model', peerId: 'peer-a' }; }
  });
  const result = await worker.runOnce();
  assert.equal(result.status, 'completed');
  assert.equal(invoked[0].taskId, 'dots-' + inference.id);
  assert.equal(invoked[1].taskId, 'dots-' + inference.id + ':refine');
  assert.match(invoked[1].systemPrompt, /self-critique/);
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
  const failingCore = { ...core, heartbeatTask: () => { throw new Error('lease_not_owned'); } };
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

test('PeerLink worker appends initial and refined inference records without prompt or response text', async t => {
  const { core, privateKey, dir } = setup(t);
  const ledgerPath = path.join(dir, 'dots-inference.jsonl');
  const ledger = createDotsInferenceLedger({ filePath: ledgerPath });
  const task = core.createTask({
    title: 'Ledgered inference',
    type: 'inference',
    input: { agent: { id: 'reviewer', objective: 'Review evidence' }, goal: 'Identify bounded risks.' }
  });
  approve(core, task, privateKey);
  const worker = createDotsPeerLinkWorker({
    core,
    workerId: 'worker-a',
    peerLinkToken: TOKEN,
    inferenceLedger: ledger,
    invokePeerLinkRuntime: async args => ({
      state: 'completed',
      output: args.taskId.endsWith(':refine') ? 'Refined evidence result.' : 'Initial evidence result.',
      model: 'qwen2.5:0.5b',
      peerId: 'peer-a'
    })
  });
  assert.equal((await worker.runOnce()).status, 'completed');
  const lines = fs.readFileSync(ledgerPath, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(lines.length, 2);
  assert.deepEqual(lines.map(line => line.phase), ['initial', 'refinement']);
  assert.deepEqual(lines.map(line => line.workerId), ['worker-a', 'worker-a']);
  assert.equal(lines[0].promptLength > 0, true);
  assert.equal(lines[0].responseLength > 0, true);
  assert.equal(lines[0].promptHash.length, 64);
  assert.equal(lines[0].responseHash.length, 64);
  assert.equal(fs.readFileSync(ledgerPath, 'utf8').includes('Initial evidence result'), false);
  assert.equal(lines.every(line => Number.isSafeInteger(line.latencyMs) && line.latencyMs >= 0), true);
});

test('Six Dots workers complete more than four measured inference tasks', async t => {
  const { core, privateKey, dir } = setup(t);
  const ledger = createDotsInferenceLedger({ filePath: path.join(dir, 'scaled-inference.jsonl') });
  const taskIds = [];
  for (let index = 0; index < 6; index += 1) {
    const task = core.createTask({
      title: 'Scaled worker ' + index,
      type: 'inference',
      input: { agent: { id: 'worker-' + index, objective: 'Measured bounded inference' }, goal: 'Produce one bounded result.' }
    });
    approve(core, task, privateKey);
    taskIds.push(task.id);
  }

  let realInferenceCalls = 0;
  for (let index = 0; index < 6; index += 1) {
    const worker = createDotsPeerLinkWorker({
      core,
      workerId: 'worker-' + index,
      peerLinkToken: TOKEN,
      inferenceLedger: ledger,
      invokePeerLinkRuntime: async args => {
        realInferenceCalls += 1;
        return {
          state: 'completed',
          output: args.taskId.endsWith(':refine') ? 'Refined measured result.' : 'Initial measured result.',
          model: 'qwen2.5:0.5b',
          peerId: 'peer-' + index
        };
      }
    });
    assert.equal((await worker.runOnce()).status, 'completed');
  }
  assert.equal(taskIds.length, 6);
  assert.equal(realInferenceCalls, 12, 'six workers each perform initial and refinement inference');
  assert.equal(realInferenceCalls > 4, true);
});
