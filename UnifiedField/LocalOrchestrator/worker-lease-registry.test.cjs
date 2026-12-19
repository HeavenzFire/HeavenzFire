'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createWorkerLeaseRegistry } = require('./worker-lease-registry.cjs');
const { createResourceAdmission } = require('./resource-admission.cjs');

function setup(options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-worker-leases-'));
  let clock = 1000000;
  const registry = createWorkerLeaseRegistry({
    eventLogPath: path.join(dir, 'events.jsonl'),
    leaseMs: 5000,
    workerStaleMs: 15000,
    now: () => clock,
    admission: createResourceAdmission({ readMetrics: () => ({ sampledAtMs: clock, cpuLoadRatio: 0.1, memoryUsedPercent: 10 }) }),
    ...options
  });
  return { dir, registry, advance(ms) { clock += ms; }, clock: () => clock };
}
function sha(text) { return crypto.createHash('sha256').update(text).digest('hex'); }
function cleanup(s) { fs.rmSync(s.dir, { recursive: true, force: true }); }

test('worker registration is idempotent and identity changes fail closed', () => {
  const s = setup();
  try {
    const a = s.registry.registerWorker({ workerId: 'worker-01', role: 'researcher', backend: 'local', capabilities: ['read'] });
    const b = s.registry.registerWorker({ workerId: 'worker-01', role: 'researcher', backend: 'local', capabilities: ['read'] });
    assert.equal(a.duplicate, false);
    assert.equal(b.duplicate, true);
    assert.equal(s.registry.snapshot().counts.registeredWorkers, 1);
    assert.throws(() => s.registry.registerWorker({ workerId: 'worker-01', role: 'builder', backend: 'local' }), /worker_identity_conflict/);
    assert.throws(() => s.registry.registerWorker({ workerId: 'worker-01', role: 'researcher', backend: 'local', capabilities: ['read', 'write'] }), /worker_identity_conflict/);
  } finally { cleanup(s); }
});

test('task enqueue is idempotent and rejects task ID collisions', () => {
  const s = setup();
  try {
    const first = s.registry.enqueueTask({ taskId: 'task-01', goal: 'review source', requiredCapabilities: ['read'] });
    const again = s.registry.enqueueTask({ taskId: 'task-01', goal: 'review source', requiredCapabilities: ['read'] });
    assert.equal(first.duplicate, false);
    assert.equal(again.duplicate, true);
    assert.throws(() => s.registry.enqueueTask({ taskId: 'task-01', goal: 'different goal' }), /task_idempotency_conflict/);
    assert.throws(() => s.registry.enqueueTask({ taskId: 'task-01', goal: 'review source', requiredCapabilities: ['write'] }), /task_idempotency_conflict/);
  } finally { cleanup(s); }
});

test('claims are exclusive, capability-scoped, and tokens are never exposed in snapshots', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-read', role: 'researcher', capabilities: ['read'] });
    s.registry.registerWorker({ workerId: 'worker-write', role: 'builder', capabilities: ['read', 'write'] });
    s.registry.enqueueTask({ taskId: 'task-write', goal: 'propose patch', requiredCapabilities: ['write'] });
    assert.equal(s.registry.claimTask({ workerId: 'worker-read' }).task, null);
    const claim = s.registry.claimTask({ workerId: 'worker-write' });
    assert.equal(claim.task.status, 'leased');
    assert.equal(s.registry.claimTask({ workerId: 'worker-write' }).reason, 'worker_already_leased');
    assert.equal(s.registry.snapshot().counts.activeWorkers, 1);
    assert.equal(JSON.stringify(s.registry.snapshot()).includes(claim.leaseToken), false);
  } finally { cleanup(s); }
});

test('separate processes cannot claim the same queued task', async () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-a', role: 'worker' });
    s.registry.registerWorker({ workerId: 'worker-b', role: 'worker' });
    s.registry.enqueueTask({ taskId: 'one-task', goal: 'single exclusive claim' });
    const script = [
      "const {createWorkerLeaseRegistry}=require(process.argv[1]);",
      "const {createResourceAdmission}=require(process.argv[4]);",
      "const admission=createResourceAdmission({readMetrics:()=>({sampledAtMs:Date.now(),cpuLoadRatio:0.1,memoryUsedPercent:10})});",
      "const r=createWorkerLeaseRegistry({eventLogPath:process.argv[2],leaseMs:5000,workerStaleMs:15000,admission});",
      "const c=r.claimTask({workerId:process.argv[3]});",
      "process.stdout.write(JSON.stringify({task:c.task&&c.task.taskId,reason:c.reason||null}));"
    ].join('');
    const claim = workerId => new Promise((resolve, reject) => {
      const child = require('node:child_process').spawn(process.execPath, ['-e', script, path.join(__dirname, 'worker-lease-registry.cjs'), path.join(s.dir, 'events.jsonl'), workerId, path.join(__dirname, 'resource-admission.cjs')], { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '', stderr = '';
      child.stdout.on('data', chunk => { stdout += chunk; });
      child.stderr.on('data', chunk => { stderr += chunk; });
      child.on('error', reject);
      child.on('close', code => code === 0 ? resolve(JSON.parse(stdout)) : reject(new Error(stderr || 'claim child exited ' + code)));
    });
    const results = await Promise.all([claim('worker-a'), claim('worker-b')]);
    assert.equal(results.filter(result => result.task === 'one-task').length, 1);
    assert.equal(s.registry.snapshot().counts.leasedTasks, 1);
  } finally { cleanup(s); }
});

test('idle worker heartbeat keeps an available worker from being marked offline', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'idle-worker', role: 'researcher' });
    s.advance(16000);
    assert.equal(s.registry.snapshot().workers[0].status, 'offline');
    const heartbeat = s.registry.heartbeatWorker({ workerId: 'idle-worker' });
    assert.equal(heartbeat.worker.status, 'idle');
    assert.equal(s.registry.snapshot().counts.idleWorkers, 1);
  } finally { cleanup(s); }
});

test('heartbeat extends lease; stale token and wrong worker cannot complete', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-01', role: 'tester', capabilities: [] });
    s.registry.enqueueTask({ taskId: 'task-01', goal: 'run tests' });
    const claim = s.registry.claimTask({ workerId: 'worker-01' });
    s.advance(3000);
    const renewed = s.registry.heartbeat({ workerId: 'worker-01', taskId: 'task-01', leaseToken: claim.leaseToken, leaseMs: 8000 });
    assert.equal(renewed.task.status, 'leased');
    assert.throws(() => s.registry.completeTask({ workerId: 'worker-02', taskId: 'task-01', leaseToken: claim.leaseToken, outputSha256: sha('out') }), /lease_invalid_or_expired/);
    assert.throws(() => s.registry.completeTask({ workerId: 'worker-01', taskId: 'task-01', leaseToken: 'x'.repeat(40), outputSha256: sha('out') }), /lease_invalid_or_expired/);
    const done = s.registry.completeTask({ workerId: 'worker-01', taskId: 'task-01', leaseToken: claim.leaseToken, outputSha256: sha('out'), evidenceRef: 'artifacts/run-1.json' });
    assert.equal(done.task.status, 'completed');
    assert.equal(s.registry.snapshot().counts.activeWorkers, 0);
  } finally { cleanup(s); }
});

test('expired lease requeues only within attempt budget and stale workers become offline', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-01', role: 'tester' });
    s.registry.enqueueTask({ taskId: 'task-01', goal: 'retry boundedly', maxAttempts: 2 });
    const first = s.registry.claimTask({ workerId: 'worker-01' });
    s.advance(6000);
    assert.equal(s.registry.snapshot().counts.queuedTasks, 1);
    const second = s.registry.claimTask({ workerId: 'worker-01' });
    assert.equal(second.task.attempts, 2);
    s.advance(6000);
    s.advance(16000);
    const snap = s.registry.snapshot();
    assert.equal(snap.counts.failedTasks, 1);
    assert.equal(snap.workers[0].status, 'offline');
    assert.throws(() => s.registry.heartbeat({ workerId: 'worker-01', taskId: 'task-01', leaseToken: second.leaseToken }), /lease_invalid_or_expired/);
    assert.ok(first.leaseToken);
  } finally { cleanup(s); }
});

test('worker failure retries only when marked retryable and within max attempts', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-01', role: 'worker' });
    s.registry.enqueueTask({ taskId: 'task-01', goal: 'retry failure', maxAttempts: 2 });
    const first = s.registry.claimTask({ workerId: 'worker-01' });
    const failed = s.registry.failTask({ workerId: 'worker-01', taskId: 'task-01', leaseToken: first.leaseToken, reason: 'temporary', retryable: true });
    assert.equal(failed.task.status, 'queued');
    const second = s.registry.claimTask({ workerId: 'worker-01' });
    const failedFinal = s.registry.failTask({ workerId: 'worker-01', taskId: 'task-01', leaseToken: second.leaseToken, reason: 'invalid output', retryable: false });
    assert.equal(failedFinal.task.status, 'failed');
  } finally { cleanup(s); }
});

test('append-only event hash chain detects edits and complete-line corruption', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-01', role: 'worker' });
    const file = path.join(s.dir, 'events.jsonl');
    const lines = fs.readFileSync(file, 'utf8').trimEnd().split('\n');
    const event = JSON.parse(lines[0]); event.payload.role = 'attacker';
    lines[0] = JSON.stringify(event);
    fs.writeFileSync(file, lines.join('\n') + '\n');
    assert.throws(() => s.registry.verify(), /worker_event_hash_mismatch/);
  } finally { cleanup(s); }
});

test('incomplete final write is truncated to the last complete event', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-01', role: 'worker' });
    fs.appendFileSync(path.join(s.dir, 'events.jsonl'), '{"partial":');
    assert.equal(s.registry.verify().eventCount, 1);
  } finally { cleanup(s); }
});

test('invalid leases, unbounded fields, and malformed hashes are rejected', () => {
  const s = setup();
  try {
    assert.throws(() => s.registry.enqueueTask({ taskId: 'task-01', goal: ' ' }), /goal_invalid/);
    assert.throws(() => s.registry.enqueueTask({ taskId: 'task-01', goal: 'goal', maxAttempts: 99 }), /max_attempts_out_of_range/);
    assert.throws(() => s.registry.registerWorker({ workerId: '../escape', role: 'worker' }), /worker_id_invalid/);
    s.registry.registerWorker({ workerId: 'worker-01', role: 'worker' });
    s.registry.enqueueTask({ taskId: 'task-01', goal: 'test' });
    const claim = s.registry.claimTask({ workerId: 'worker-01' });
    assert.throws(() => s.registry.completeTask({ workerId: 'worker-01', taskId: 'task-01', leaseToken: claim.leaseToken, outputSha256: 'bad' }), /output_sha256_must_be_sha256/);
  } finally { cleanup(s); }
});

test('verify is read-only and does not expire an overdue lease', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-verify', role: 'tester' });
    s.registry.enqueueTask({ taskId: 'task-verify', goal: 'verify without mutation', maxAttempts: 2 });
    s.registry.claimTask({ workerId: 'worker-verify' });
    s.advance(6000);

    const file = path.join(s.dir, 'events.jsonl');
    const before = fs.readFileSync(file, 'utf8');
    const result = s.registry.verify();
    const after = fs.readFileSync(file, 'utf8');

    assert.equal(result.ok, true);
    assert.equal(result.eventCount, 3);
    assert.equal(after, before);
  } finally { cleanup(s); }
});


test('expired lease cannot publish after retry; accepted completion is single-use', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-recovery', role: 'worker' });
    s.registry.enqueueTask({ taskId: 'task-recovery', goal: 'idempotent recovery', maxAttempts: 2 });
    const first = s.registry.claimTask({ workerId: 'worker-recovery' });
    s.advance(6000);
    assert.equal(s.registry.snapshot().counts.queuedTasks, 1);

    const second = s.registry.claimTask({ workerId: 'worker-recovery' });
    assert.equal(second.task.attempts, 2);
    assert.throws(() => s.registry.completeTask({
      workerId: 'worker-recovery', taskId: 'task-recovery',
      leaseToken: first.leaseToken, outputSha256: sha('stale-result')
    }), /lease_invalid_or_expired/);

    const accepted = s.registry.completeTask({
      workerId: 'worker-recovery', taskId: 'task-recovery',
      leaseToken: second.leaseToken, outputSha256: sha('accepted-result'),
      evidenceRef: 'evidence/task-recovery.json'
    });
    assert.equal(accepted.task.status, 'completed');
    assert.throws(() => s.registry.completeTask({
      workerId: 'worker-recovery', taskId: 'task-recovery',
      leaseToken: second.leaseToken, outputSha256: sha('duplicate-result')
    }), /lease_invalid_or_expired/);
    assert.equal(s.registry.snapshot().counts.completedTasks, 1);
    assert.equal(s.registry.snapshot().counts.failedTasks, 0);
    assert.equal(s.registry.verify().ok, true);
  } finally { cleanup(s); }
});

test('retryable failure at the attempt ceiling becomes terminal', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-ceiling', role: 'worker' });
    s.registry.enqueueTask({ taskId: 'task-ceiling', goal: 'no unbounded retries', maxAttempts: 1 });
    const claim = s.registry.claimTask({ workerId: 'worker-ceiling' });
    const failed = s.registry.failTask({
      workerId: 'worker-ceiling', taskId: 'task-ceiling',
      leaseToken: claim.leaseToken, reason: 'transient but no retry budget', retryable: true
    });
    assert.equal(failed.task.status, 'failed');
    assert.equal(failed.task.attempts, 1);
    assert.equal(s.registry.snapshot().counts.queuedTasks, 0);
  } finally { cleanup(s); }
});
