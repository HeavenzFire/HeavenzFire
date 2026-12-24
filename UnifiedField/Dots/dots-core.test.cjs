'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createDotsCore, canonicalJson } = require('./dots-core.cjs');

function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-dots-'));
  const journalPath = path.join(dir, 'dots-events.jsonl');
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath, ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }), ...options });
  t.after(() => { core.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { core, journalPath, dir, ownerPrivateKey: owner.privateKey, ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }) };
}


function approve(core, task, privateKey, timestamp = Date.now()) {
  const approval = { approvedBy: 'local-owner', reason: 'Explicitly approved test task', issuedAt: timestamp, expiresAt: timestamp + 60000 };
  const payload = core.approvalPayload(task.id, approval);
  approval.signature = crypto.sign(null, Buffer.from(canonicalJson(payload)), privateKey).toString('base64');
  return core.approveTask(task.id, approval);
}

function signControl(core, privateKey, action, timestamp = Date.now()) {
  const control = { action, reason: 'Owner-authorized test control', issuedAt: timestamp, expiresAt: timestamp + 60000 };
  const payload = core.controlPayload(control);
  control.signature = crypto.sign(null, Buffer.from(canonicalJson(payload)), privateKey).toString('base64');
  return core.setRunState(control);
}

function makeTask(core, extra = {}) {
  return core.createTask({ title: 'Inspect local project health', type: 'review', input: { repo: 'HeavenzFire/HeavenzFire' }, ...extra });
}

test('leased task cancellation requires the current fenced worker identity and is journaled as cancelled', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-dots-cancel-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }) });
  t.after(() => { core.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const task = core.createTask({ title: 'Fenced cancellation', type: 'inference', input: { goal: 'test' } });
  const approval = { approvedBy: 'local-owner', reason: 'Test fenced cancellation', issuedAt: Date.now(), expiresAt: Date.now() + 60000 };
  approval.signature = crypto.sign(null, Buffer.from(canonicalJson(core.approvalPayload(task.id, approval))), owner.privateKey).toString('base64');
  core.approveTask(task.id, approval);
  const lease = core.claimNext('worker-cancel-test', ['inference']);
  assert.throws(() => core.cancelTask(task.id, 'different-worker', lease.leaseGeneration), { code: 'lease_not_owned' });
  const cancelled = core.cancelTask(task.id, 'worker-cancel-test', lease.leaseGeneration);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(core.listTasks()[0].status, 'cancelled');
  assert.equal(core.status().counts.cancelled, 1);
});

test('new tasks require explicit approval before a worker can claim them', t => {
  const { core, ownerPrivateKey } = setup(t);
  const task = makeTask(core);
  assert.equal(task.status, 'awaiting_approval');
  assert.equal(core.claimNext('worker-a'), null);
  assert.throws(() => core.approveTask(task.id, { approvedBy: 'operator' }), { code: 'approval_reason_required' });
  const approved = approve(core, task, ownerPrivateKey);
  assert.equal(approved.status, 'queued');
  assert.equal(core.claimNext('worker-a').status, 'leased');
});

test('expired queued approvals survive journal recovery and require a fresh owner signature', t => {
  let now = 1000;
  const { core, ownerPrivateKey, ownerPublicKeyPem, journalPath } = setup(t, { now: () => now });
  const task = makeTask(core);
  approve(core, task, ownerPrivateKey, now);
  assert.equal(core.listTasks()[0].status, 'queued');
  now += 60001;
  assert.equal(core.claimNext('worker-a'), null);
  assert.equal(core.listTasks()[0].status, 'awaiting_approval');
  assert.equal(core.listTasks()[0].approved, false);
  core.close();
  const recovered = createDotsCore({ journalPath, ownerPublicKeyPem, now: () => now });
  assert.equal(recovered.listTasks()[0].status, 'awaiting_approval');
  assert.equal(recovered.listTasks()[0].approved, false);
  approve(recovered, recovered.listTasks()[0], ownerPrivateKey, now);
  assert.equal(recovered.claimNext('worker-a').status, 'leased');
  recovered.close();
});

test('scheduled tasks remain queued until their due time', t => {
  let now = 1000;
  const { core, ownerPrivateKey } = setup(t, { now: () => now });
  const task = makeTask(core, { runAt: 2000, idempotencyKey: 'daily-review-1' });
  approve(core, task, ownerPrivateKey, now);
  assert.equal(core.claimNext('worker-a'), null);
  now = 2000;
  assert.equal(core.claimNext('worker-a').id, task.id);
});

test('idempotency prevents duplicate task creation', t => {
  const { core, ownerPrivateKey } = setup(t);
  const a = makeTask(core, { idempotencyKey: 'same-request' });
  const b = makeTask(core, { idempotencyKey: 'same-request', title: 'Different retry title' });
  assert.equal(a.id, b.id);
  assert.equal(core.status().taskCount, 1);
});

test('only the current lease owner can complete a task', t => {
  const { core, ownerPrivateKey } = setup(t);
  const task = makeTask(core);
  approve(core, task, ownerPrivateKey);
  core.claimNext('worker-a');
  const lease = core.listTasks()[0];
  assert.throws(() => core.completeTask(task.id, 'worker-b', lease.leaseGeneration, { ok: true }), { code: 'lease_not_owned' });
  assert.equal(core.completeTask(task.id, 'worker-a', lease.leaseGeneration, { ok: true }).status, 'completed');
});

test('expired leases are requeued and fenced against stale same-worker results', t => {
  let now = 1000;
  const { core, ownerPrivateKey } = setup(t, { now: () => now, leaseMs: 1000 });
  const task = makeTask(core);
  approve(core, task, ownerPrivateKey, now);
  const firstLease = core.claimNext('worker-a');
  now = 2500;
  const reclaimed = core.claimNext('worker-a');
  assert.equal(reclaimed.id, task.id);
  assert.equal(reclaimed.workerId, 'worker-a');
  assert.equal(reclaimed.leaseGeneration, firstLease.leaseGeneration + 1);
  assert.throws(() => core.completeTask(task.id, 'worker-a', firstLease.leaseGeneration, { stale: true }), { code: 'lease_not_owned' });
});

test('journal recovery restores tasks and verifies the hash chain', t => {
  const { core, journalPath, ownerPrivateKey, ownerPublicKeyPem } = setup(t);
  const task = makeTask(core);
  approve(core, task, ownerPrivateKey);
  core.close();
  const recovered = createDotsCore({ journalPath, ownerPublicKeyPem });
  assert.equal(recovered.listTasks()[0].id, task.id);
  assert.equal(recovered.listTasks()[0].status, 'queued');
  recovered.close();
});

test('tampered journal fails closed', t => {
  const { core, journalPath, ownerPublicKeyPem } = setup(t);
  makeTask(core);
  core.close();
  const content = fs.readFileSync(journalPath, 'utf8').replace('Inspect local project health', 'Altered project health');
  fs.writeFileSync(journalPath, content);
  assert.throws(() => createDotsCore({ journalPath, ownerPublicKeyPem }), { code: 'journal_integrity_failure' });
});

test('malformed task and worker identifiers are rejected', t => {
  const { core, ownerPrivateKey } = setup(t);
  assert.throws(() => core.createTask({ title: 'x', type: 'shell' }), { code: 'invalid_task_type' });
  assert.throws(() => core.claimNext('bad worker id'), { code: 'invalid_worker_id' });
});

test('cooperative cancellation remains terminal after journal reconstruction', t => {
  const { core, journalPath, ownerPublicKeyPem, ownerPrivateKey } = setup(t);
  const task = makeTask(core, { type: 'inference' });
  approve(core, task, ownerPrivateKey);
  const lease = core.claimNext('worker-a', ['inference']);
  core.cancelTask(task.id, 'worker-a', lease.leaseGeneration);
  core.close();
  const recovered = createDotsCore({ journalPath, ownerPublicKeyPem });
  assert.equal(recovered.listTasks()[0].status, 'cancelled');
  assert.equal(recovered.status().counts.cancelled, 1);
  assert.equal(recovered.claimNext('worker-b', ['inference']), null);
  recovered.close();
});

test('owner cancellation cannot impersonate a leased worker acknowledgement', t => {
  const { core, ownerPrivateKey } = setup(t);
  const task = makeTask(core);
  approve(core, task, ownerPrivateKey);
  core.claimNext('worker-a');
  assert.throws(() => core.cancelTask(task.id), { code: 'lease_not_owned' });
  assert.equal(core.listTasks()[0].status, 'leased');
});

test('worker capability filters leave unsupported task types queued', t => {
  const { core, ownerPrivateKey } = setup(t);
  const review = makeTask(core);
  approve(core, review, ownerPrivateKey);
  assert.equal(core.claimNext('inference-worker', ['inference']), null);
  assert.equal(core.listTasks()[0].status, 'queued');
  assert.throws(() => core.claimNext('worker-a', ['shell']), { code: 'invalid_task_capability' });
});

test('unsigned and task-substituted approvals are rejected', t => {
  const { core, ownerPrivateKey } = setup(t);
  const task = makeTask(core);
  assert.throws(() => core.approveTask(task.id, { approvedBy: 'owner', reason: 'Unsigned' }), { code: 'owner_signature_expired' });
  const other = makeTask(core, { idempotencyKey: 'other-task' });
  const approval = { approvedBy: 'local-owner', reason: 'Signed for a different task', issuedAt: Date.now(), expiresAt: Date.now() + 60000 };
  const wrongPayload = core.approvalPayload(other.id, approval);
  approval.signature = crypto.sign(null, Buffer.from(canonicalJson(wrongPayload)), ownerPrivateKey).toString('base64');
  assert.throws(() => core.approveTask(task.id, approval), { code: 'invalid_owner_signature' });
});

test('owner pause is durable and blocks new leases until signed resume', t => {
  const { core, ownerPrivateKey, journalPath } = setup(t);
  const task = makeTask(core);
  approve(core, task, ownerPrivateKey);
  signControl(core, ownerPrivateKey, 'pause');
  assert.equal(core.status().paused, true);
  assert.equal(core.claimNext('worker-a'), null);
  core.close();
  const recovered = createDotsCore({
    journalPath,
    ownerPublicKeyPem: crypto.createPublicKey(ownerPrivateKey).export({ type: 'spki', format: 'pem' })
  });
  assert.equal(recovered.status().paused, true);
  const resumeIssuedAt = Math.max(Date.now(), recovered.status().lastOwnerControlIssuedAt + 1);
  const resumed = { action: 'resume', reason: 'Owner resumes local queue', issuedAt: resumeIssuedAt, expiresAt: resumeIssuedAt + 60000 };
  const payload = recovered.controlPayload(resumed);
  resumed.signature = crypto.sign(null, Buffer.from(canonicalJson(payload)), ownerPrivateKey).toString('base64');
  recovered.setRunState(resumed);
  assert.equal(recovered.status().paused, false);
  assert.equal(recovered.claimNext('worker-a').status, 'leased');
  recovered.close();
});

test('owner control signatures cannot be replayed', t => {
  const { core, ownerPrivateKey } = setup(t);
  const control = { action: 'pause', reason: 'Replay protection test', issuedAt: Date.now(), expiresAt: Date.now() + 60000 };
  const payload = core.controlPayload(control);
  control.signature = crypto.sign(null, Buffer.from(canonicalJson(payload)), ownerPrivateKey).toString('base64');
  core.setRunState(control);
  assert.throws(() => core.setRunState(control), { code: 'owner_control_replay' });
});
