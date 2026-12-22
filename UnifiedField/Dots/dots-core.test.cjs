'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDotsCore } = require('./dots-core.cjs');

function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-dots-'));
  const journalPath = path.join(dir, 'dots-events.jsonl');
  const core = createDotsCore({ journalPath, ...options });
  t.after(() => { core.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { core, journalPath, dir };
}

function makeTask(core, extra = {}) {
  return core.createTask({ title: 'Inspect local project health', type: 'review', input: { repo: 'HeavenzFire/HeavenzFire' }, ...extra });
}

test('new tasks require explicit approval before a worker can claim them', t => {
  const { core } = setup(t);
  const task = makeTask(core);
  assert.equal(task.status, 'awaiting_approval');
  assert.equal(core.claimNext('worker-a'), null);
  assert.throws(() => core.approveTask(task.id, { approvedBy: 'operator' }), { code: 'approval_reason_required' });
  const approved = core.approveTask(task.id, { approvedBy: 'operator', reason: 'Read-only review requested' });
  assert.equal(approved.status, 'queued');
  assert.equal(core.claimNext('worker-a').status, 'leased');
});

test('scheduled tasks remain queued until their due time', t => {
  let now = 1000;
  const { core } = setup(t, { now: () => now });
  const task = makeTask(core, { runAt: 2000, idempotencyKey: 'daily-review-1' });
  core.approveTask(task.id, { approvedBy: 'operator', reason: 'Approved scheduled review' });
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
  const { core } = setup(t);
  const task = makeTask(core);
  core.approveTask(task.id, { approvedBy: 'operator', reason: 'Run bounded review' });
  core.claimNext('worker-a');
  const lease = core.listTasks()[0];
  assert.throws(() => core.completeTask(task.id, 'worker-b', lease.leaseGeneration, { ok: true }), { code: 'lease_not_owned' });
  assert.equal(core.completeTask(task.id, 'worker-a', lease.leaseGeneration, { ok: true }).status, 'completed');
});

test('expired leases are requeued and fenced against stale same-worker results', t => {
  let now = 1000;
  const { core } = setup(t, { now: () => now, leaseMs: 1000 });
  const task = makeTask(core);
  core.approveTask(task.id, { approvedBy: 'operator', reason: 'Lease recovery test' });
  const firstLease = core.claimNext('worker-a');
  now = 2500;
  const reclaimed = core.claimNext('worker-a');
  assert.equal(reclaimed.id, task.id);
  assert.equal(reclaimed.workerId, 'worker-a');
  assert.equal(reclaimed.leaseGeneration, firstLease.leaseGeneration + 1);
  assert.throws(() => core.completeTask(task.id, 'worker-a', firstLease.leaseGeneration, { stale: true }), { code: 'lease_not_owned' });
});

test('journal recovery restores tasks and verifies the hash chain', t => {
  const { core, journalPath } = setup(t);
  const task = makeTask(core);
  core.approveTask(task.id, { approvedBy: 'operator', reason: 'Recovery test' });
  core.close();
  const recovered = createDotsCore({ journalPath });
  assert.equal(recovered.listTasks()[0].id, task.id);
  assert.equal(recovered.listTasks()[0].status, 'queued');
  recovered.close();
});

test('tampered journal fails closed', t => {
  const { core, journalPath } = setup(t);
  makeTask(core);
  core.close();
  const content = fs.readFileSync(journalPath, 'utf8').replace('Inspect local project health', 'Altered project health');
  fs.writeFileSync(journalPath, content);
  assert.throws(() => createDotsCore({ journalPath }), { code: 'journal_integrity_failure' });
});

test('malformed task and worker identifiers are rejected', t => {
  const { core } = setup(t);
  assert.throws(() => core.createTask({ title: 'x', type: 'shell' }), { code: 'invalid_task_type' });
  assert.throws(() => core.claimNext('bad worker id'), { code: 'invalid_worker_id' });
});

test('leased tasks cannot be cancelled without cooperative worker stop support', t => {
  const { core } = setup(t);
  const task = makeTask(core);
  core.approveTask(task.id, { approvedBy: 'operator', reason: 'Cancellation boundary test' });
  core.claimNext('worker-a');
  assert.throws(() => core.cancelTask(task.id), { code: 'task_running' });
});

test('worker capability filters leave unsupported task types queued', t => {
  const { core } = setup(t);
  const review = makeTask(core);
  core.approveTask(review.id, { approvedBy: 'operator', reason: 'Capability filter test' });
  assert.equal(core.claimNext('inference-worker', ['inference']), null);
  assert.equal(core.listTasks()[0].status, 'queued');
  assert.throws(() => core.claimNext('worker-a', ['shell']), { code: 'invalid_task_capability' });
});
