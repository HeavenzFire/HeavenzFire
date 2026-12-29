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
  const { core } = setup(t);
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
  now = 3500;
  assert.equal(core.claimNext('worker-a'), null);
  now = 4500;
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
  const { core } = setup(t);
  assert.throws(() => core.createTask({ title: 'x', type: 'shell' }), { code: 'invalid_task_type' });
  assert.throws(() => core.claimNext('bad worker id'), { code: 'invalid_worker_id' });
});

test('leased tasks cannot be cancelled without cooperative worker stop support', t => {
  const { core, ownerPrivateKey } = setup(t);
  const task = makeTask(core);
  approve(core, task, ownerPrivateKey);
  core.claimNext('worker-a');
  assert.throws(() => core.cancelTask(task.id), { code: 'task_running' });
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

test('lease heartbeat extends only the current fenced lease and survives replay', t => {
  let now = 1000;
  const { core, ownerPrivateKey, journalPath, ownerPublicKeyPem } = setup(t, { now: () => now, leaseMs: 1000 });
  const task = makeTask(core);
  approve(core, task, ownerPrivateKey, now);
  const lease = core.claimNext('worker-a');
  now = 1500;
  const renewed = core.heartbeatTask(task.id, 'worker-a', lease.leaseGeneration, 2000);
  assert.equal(renewed.leaseUntil, 3500);
  assert.throws(() => core.heartbeatTask(task.id, 'worker-b', lease.leaseGeneration, 2000), { code: 'lease_not_owned' });
  core.close();
  const recovered = createDotsCore({ journalPath, ownerPublicKeyPem, now: () => now, leaseMs: 1000 });
  assert.equal(recovered.listTasks()[0].leaseUntil, 3500);
  recovered.close();
});

test('cooperative release requeues without consuming retry budget and respects delay', t => {
  let now = 1000;
  const { core, ownerPrivateKey } = setup(t, { now: () => now, leaseMs: 1000 });
  const task = makeTask(core, { maxRetries: 1 });
  approve(core, task, ownerPrivateKey, now);
  const lease = core.claimNext('worker-a');
  const released = core.releaseTask(task.id, 'worker-a', lease.leaseGeneration, 'orchestrator_busy', 5000);
  assert.equal(released.status, 'queued');
  assert.equal(released.retryCount, 0);
  assert.equal(core.claimNext('worker-b'), null);
  now += 5000;
  const reclaimed = core.claimNext('worker-b');
  assert.equal(reclaimed.id, task.id);
  assert.equal(reclaimed.retryCount, 0);
});

test('retryable failures and expired leases obey the owner-approved retry bound', t => {
  let now = 1000;
  const { core, ownerPrivateKey } = setup(t, { now: () => now, leaseMs: 1000 });
  const task = makeTask(core, { maxRetries: 1 });
  approve(core, task, ownerPrivateKey, now);
  const first = core.claimNext('worker-a');
  core.failTask(task.id, 'worker-a', first.leaseGeneration, 'temporary transport error', { retryable: true, retryDelayMs: 1000 });
  assert.equal(core.listTasks()[0].status, 'queued');
  assert.equal(core.listTasks()[0].retryCount, 1);
  now += 1000;
  const second = core.claimNext('worker-a');
  assert.equal(second.id, task.id);
  now += 1001;
  assert.equal(core.claimNext('worker-a'), null);
  assert.equal(core.listTasks()[0].status, 'failed');
  assert.equal(core.listTasks()[0].error, 'lease_expired_max_retries_exceeded');
});

test('maxRetries is bounded and included in the owner-approved task digest', t => {
  const { core, ownerPrivateKey } = setup(t);
  assert.throws(() => makeTask(core, { maxRetries: 6 }), { code: 'invalid_max_retries' });
  const task = makeTask(core, { maxRetries: 0 });
  const changed = { ...task, maxRetries: 1 };
  assert.notEqual(core.approvalPayload(task.id, { approvedBy: 'owner', reason: 'test', issuedAt: Date.now(), expiresAt: Date.now()+1000 }).taskDigest,
    require('node:crypto').createHash('sha256').update(canonicalJson({ id: changed.id, title: changed.title, type: changed.type, input: changed.input, createdAt: changed.createdAt, runAt: changed.runAt, maxRetries: changed.maxRetries })).digest('hex'));
});

test('Dots Core exposes the durable six-state lifecycle alongside legacy task APIs', t => {
  const { core, journalPath, ownerPublicKeyPem } = setup(t);
  const dot = core.lifecycle.createDot({ id: 'core-dot-1', idempotencyKey: 'core-request-1' });
  assert.equal(dot.state, 'PENDING');
  const lease = core.lifecycle.leaseNext('core-worker');
  assert.equal(lease.id, dot.id);
  core.lifecycle.start(dot.id, 'core-worker', lease.leaseEpoch);
  core.lifecycle.commit(dot.id, 'core-worker', lease.leaseEpoch, { ok: true }, 'core-commit-1');
  assert.equal(core.lifecycle.getDot(dot.id).state, 'COMMITTED');
  core.close();
  const recovered = createDotsCore({
    journalPath,
    ownerPublicKeyPem,
    lifecycleJournalPath: journalPath + '.lifecycle.wal.jsonl'
  });
  assert.equal(recovered.lifecycle.getDot(dot.id).state, 'COMMITTED');
  recovered.close();
});
