'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createWorkerLeaseRegistry } = require('./worker-lease-registry.cjs');

function setup(options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-worker-leases-'));
  let clock = 1000000;
  const registry = createWorkerLeaseRegistry({
    eventLogPath: path.join(dir, 'events.jsonl'),
    leaseMs: 5000,
    workerStaleMs: 15000,
    now: () => clock,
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
      "const r=createWorkerLeaseRegistry({eventLogPath:process.argv[2],leaseMs:5000,workerStaleMs:15000});",
      "const c=r.claimTask({workerId:process.argv[3]});",
      "process.stdout.write(JSON.stringify({task:c.task&&c.task.taskId,reason:c.reason||null}));"
    ].join('');
    const claim = workerId => new Promise((resolve, reject) => {
      const child = require('node:child_process').spawn(process.execPath, ['-e', script, path.join(__dirname, 'worker-lease-registry.cjs'), path.join(s.dir, 'events.jsonl'), workerId], { stdio: ['ignore', 'pipe', 'pipe'] });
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
    const renewed = s.registry.heartbeat({ workerId: 'worker-01', taskId: 'task-01', leaseToken: claim.leaseToken, fenceGeneration: claim.task.fenceGeneration, leaseMs: 8000 });
    assert.equal(renewed.task.status, 'leased');
    assert.throws(() => s.registry.completeTask({ workerId: 'worker-02', taskId: 'task-01', leaseToken: claim.leaseToken, fenceGeneration: claim.task.fenceGeneration, outputSha256: sha('out') }), /lease_invalid_or_expired/);
    assert.throws(() => s.registry.completeTask({ workerId: 'worker-01', taskId: 'task-01', leaseToken: 'x'.repeat(40), fenceGeneration: claim.task.fenceGeneration, outputSha256: sha('out') }), /lease_invalid_or_expired/);
    const done = s.registry.completeTask({ workerId: 'worker-01', taskId: 'task-01', leaseToken: claim.leaseToken, fenceGeneration: claim.task.fenceGeneration, outputSha256: sha('out'), evidenceRef: 'artifacts/run-1.json' });
    assert.equal(done.task.status, 'completed');
    assert.equal(s.registry.snapshot().counts.activeWorkers, 0);
  } finally { cleanup(s); }
});


test('worker process crash expires its lease, fences stale completion, and rejects replay', async () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'crashed-worker', role: 'worker' });
    s.registry.registerWorker({ workerId: 'recovery-worker', role: 'worker' });
    s.registry.enqueueTask({ taskId: 'crash-recovery-task', goal: 'recover after abrupt worker exit', maxAttempts: 2 });

    const script = [
      "const {createWorkerLeaseRegistry}=require(process.argv[1]);",
      "const r=createWorkerLeaseRegistry({eventLogPath:process.argv[2],leaseMs:5000,workerStaleMs:15000,now:()=>1000000});",
      "const c=r.claimTask({workerId:'crashed-worker'});",
      "if(!c.task) process.exit(2);",
      "process.stdout.write(JSON.stringify({taskId:c.task.taskId,fenceGeneration:c.task.fenceGeneration,leaseToken:c.leaseToken}),()=>process.exit(0));"
    ].join('');
    const crashedClaim = await new Promise((resolve, reject) => {
      const child = require('node:child_process').spawn(process.execPath, [
        '-e', script,
        path.join(__dirname, 'worker-lease-registry.cjs'),
        path.join(s.dir, 'events.jsonl')
      ], { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '', stderr = '';
      child.stdout.on('data', chunk => { stdout += chunk; });
      child.stderr.on('data', chunk => { stderr += chunk; });
      child.on('error', reject);
      child.on('close', code => {
        if (code !== 0) return reject(new Error(stderr || 'crashed worker exited ' + code));
        try { resolve(JSON.parse(stdout)); } catch (error) { reject(error); }
      });
    });

    assert.equal(crashedClaim.taskId, 'crash-recovery-task');
    assert.equal(crashedClaim.fenceGeneration, 1);
    s.advance(6000);

    const recovered = s.registry.claimTask({ workerId: 'recovery-worker' });
    assert.equal(recovered.task.taskId, 'crash-recovery-task');
    assert.equal(recovered.task.attempts, 2);
    assert.equal(recovered.task.fenceGeneration, 2);
    assert.throws(() => s.registry.heartbeat({
      workerId: 'crashed-worker',
      taskId: 'crash-recovery-task',
      leaseToken: crashedClaim.leaseToken,
      fenceGeneration: crashedClaim.fenceGeneration
    }), /lease_invalid_or_expired/);
    assert.throws(() => s.registry.completeTask({
      workerId: 'crashed-worker',
      taskId: 'crash-recovery-task',
      leaseToken: crashedClaim.leaseToken,
      fenceGeneration: crashedClaim.fenceGeneration,
      outputSha256: sha('stale crashed-worker output')
    }), /lease_invalid_or_expired/);

    const done = s.registry.completeTask({
      workerId: 'recovery-worker',
      taskId: 'crash-recovery-task',
      leaseToken: recovered.leaseToken,
      fenceGeneration: recovered.task.fenceGeneration,
      outputSha256: sha('recovered worker output'),
      evidenceRef: 'artifacts/crash-recovery.json'
    });
    assert.equal(done.task.status, 'completed');
    assert.equal(done.task.result.fenceGeneration, 2);
    assert.equal(s.registry.verify().ok, true);
    const journal = fs.readFileSync(path.join(s.dir, 'events.jsonl'), 'utf8');
    assert.equal(journal.includes(crashedClaim.leaseToken), false);
    assert.equal(journal.includes(recovered.leaseToken), false);
  } finally { cleanup(s); }
});

test('expired lease requeues only within attempt budget and stale workers become offline', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-01', role: 'tester' });
    s.registry.enqueueTask({ taskId: 'task-01', goal: 'retry boundedly', maxAttempts: 2 });
    const first = s.registry.claimTask({ workerId: 'worker-01' });
    s.advance(6000);
    const observed = s.registry.snapshot();
    assert.equal(observed.counts.queuedTasks, 0);
    assert.equal(observed.counts.leasedTasks, 1);
    assert.equal(observed.counts.expiredLeases, 1);
    const second = s.registry.claimTask({ workerId: 'worker-01' });
    assert.equal(second.task.attempts, 2);
    assert.equal(second.task.fenceGeneration, 2);
    s.advance(6000);
    s.advance(16000);
    assert.throws(() => s.registry.heartbeat({ workerId: 'worker-01', taskId: 'task-01', leaseToken: second.leaseToken, fenceGeneration: second.task.fenceGeneration }), /lease_invalid_or_expired/);
    const snap = s.registry.snapshot();
    assert.equal(snap.counts.failedTasks, 1);
    assert.equal(snap.workers[0].status, 'offline');
    assert.ok(first.leaseToken);
  } finally { cleanup(s); }
});

test('worker failure retries only when marked retryable and within max attempts', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-01', role: 'worker' });
    s.registry.enqueueTask({ taskId: 'task-01', goal: 'retry failure', maxAttempts: 2 });
    const first = s.registry.claimTask({ workerId: 'worker-01' });
    const failed = s.registry.failTask({ workerId: 'worker-01', taskId: 'task-01', leaseToken: first.leaseToken, fenceGeneration: first.task.fenceGeneration, reason: 'temporary', retryable: true });
    assert.equal(failed.task.status, 'queued');
    const second = s.registry.claimTask({ workerId: 'worker-01' });
    const failedFinal = s.registry.failTask({ workerId: 'worker-01', taskId: 'task-01', leaseToken: second.leaseToken, fenceGeneration: second.task.fenceGeneration, reason: 'invalid output', retryable: false });
    assert.equal(failedFinal.task.status, 'failed');
  } finally { cleanup(s); }
});


test('fencing generation advances on re-lease and rejects stale worker completion', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-old', role: 'worker' });
    s.registry.registerWorker({ workerId: 'worker-new', role: 'worker' });
    s.registry.enqueueTask({ taskId: 'fenced-task', goal: 'reject stale side effects', maxAttempts: 3 });
    const first = s.registry.claimTask({ workerId: 'worker-old' });
    assert.equal(first.task.fenceGeneration, 1);
    s.advance(6000);
    const second = s.registry.claimTask({ workerId: 'worker-new' });
    assert.equal(second.task.fenceGeneration, 2);
    assert.equal(second.task.lease.fenceGeneration, 2);
    assert.throws(() => s.registry.heartbeat({ workerId: 'worker-old', taskId: 'fenced-task', leaseToken: first.leaseToken, fenceGeneration: first.task.fenceGeneration }), /lease_invalid_or_expired/);
    assert.throws(() => s.registry.completeTask({ workerId: 'worker-old', taskId: 'fenced-task', leaseToken: first.leaseToken, fenceGeneration: first.task.fenceGeneration, outputSha256: sha('stale output') }), /lease_invalid_or_expired/);
    assert.throws(() => s.registry.failTask({ workerId: 'worker-old', taskId: 'fenced-task', leaseToken: first.leaseToken, fenceGeneration: first.task.fenceGeneration, reason: 'stale failure', retryable: true }), /lease_invalid_or_expired/);
    assert.throws(() => s.registry.heartbeat({ workerId: 'worker-new', taskId: 'fenced-task', leaseToken: second.leaseToken, leaseMs: 5000 }), /lease_invalid_or_expired/);
    const completed = s.registry.completeTask({ workerId: 'worker-new', taskId: 'fenced-task', leaseToken: second.leaseToken, fenceGeneration: second.task.fenceGeneration, outputSha256: sha('current output') });
    assert.equal(completed.task.status, 'completed');
    assert.equal(completed.task.result.fenceGeneration, 2);
    assert.equal(s.registry.verify().ok, true);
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

test('verification preserves an incomplete journal tail and reports it explicitly', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-01', role: 'worker' });
    const file = path.join(s.dir, 'events.jsonl');
    fs.appendFileSync(file, '{"partial":');
    const before = fs.readFileSync(file);
    const result = s.registry.verify();
    const after = fs.readFileSync(file);

    assert.deepEqual(result, {
      ok: false,
      error: 'worker_event_incomplete_tail',
      completeEventCount: 1,
      incompleteTailBytes: Buffer.byteLength('{"partial":')
    });
    assert.deepEqual(after, before);
    assert.throws(
      () => s.registry.enqueueTask({ taskId: 'task-after-torn-tail', goal: 'must not append' }),
      /worker_event_incomplete_tail/
    );
    assert.deepEqual(fs.readFileSync(file), before);
  } finally { cleanup(s); }
});

test('audit journal excludes task bodies and preserves worker-only payload delivery', () => {
  const s = setup();
  try {
    const goal = 'sensitive customer-provided task body';
    const queued = s.registry.enqueueTask({
      taskId: 'private-task',
      goal,
      correlationId: 'case-2026-001',
      traceId: 'trace-2026-001'
    });
    const journal = fs.readFileSync(path.join(s.dir, 'events.jsonl'), 'utf8');
    const snapshot = s.registry.snapshot();

    assert.equal(journal.includes(goal), false);
    assert.equal(JSON.stringify(queued).includes(goal), false);
    assert.equal(JSON.stringify(snapshot).includes(goal), false);
    assert.equal(queued.task.traceId, 'trace-2026-001');
    assert.equal(queued.task.correlationId, 'case-2026-001');

    const payloadDir = path.join(s.dir, 'events.jsonl.payloads');
    const payloadFiles = fs.readdirSync(payloadDir);
    assert.equal(payloadFiles.length, 1);
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(path.join(payloadDir, payloadFiles[0])).mode & 0o777, 0o600);
    }

    s.registry.registerWorker({ workerId: 'worker-private', role: 'worker' });
    const claim = s.registry.claimTask({ workerId: 'worker-private' });
    assert.equal(claim.task.goal, goal);
    assert.equal(claim.task.traceId, 'trace-2026-001');

const events = fs.readFileSync(path.join(s.dir, 'events.jsonl'), 'utf8').trimEnd().split(/\r?\n/).map(JSON.parse);
    const taskEvents = events.filter(event => event.payload && event.payload.taskId === 'private-task');
    assert.ok(taskEvents.length >= 2);
    assert.ok(taskEvents.every(event => event.traceId === 'trace-2026-001'));
    assert.ok(taskEvents.every(event => event.correlationId === 'case-2026-001'));
    for (let i = 1; i < events.length; i++) assert.equal(events[i].causationId, events[i - 1].eventId);
  } finally { cleanup(s); }
});

test('tampered private payload is rejected before a lease event is appended', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-tamper', role: 'worker' });
    s.registry.enqueueTask({ taskId: 'payload-tamper', goal: 'original body' });
    const payloadDir = path.join(s.dir, 'events.jsonl.payloads');
    const file = path.join(payloadDir, fs.readdirSync(payloadDir)[0]);
    const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    payload.goal = 'modified body';
    fs.writeFileSync(file, JSON.stringify(payload));
    const before = fs.readFileSync(path.join(s.dir, 'events.jsonl'), 'utf8');
    assert.throws(() => s.registry.claimTask({ workerId: 'worker-tamper' }), /task_payload_integrity_invalid/);
    assert.equal(fs.readFileSync(path.join(s.dir, 'events.jsonl'), 'utf8'), before);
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
    assert.throws(() => s.registry.completeTask({ workerId: 'worker-01', taskId: 'task-01', leaseToken: claim.leaseToken, fenceGeneration: claim.task.fenceGeneration, outputSha256: 'bad' }), /output_sha256_must_be_sha256/);
  } finally { cleanup(s); }
});

test('malformed stale lock is not stolen without a verifiable dead owner', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-worker-lock-recovery-'));
  const eventLogPath = path.join(dir, 'events.jsonl');
  const lockPath = eventLogPath + '.lock';
  const registry = createWorkerLeaseRegistry({
    eventLogPath,
    lockTimeoutMs: 20,
    staleLockMs: 1
  });
  try {
    fs.writeFileSync(lockPath, '{partial-lock-metadata');
    const old = new Date(Date.now() - 60000);
    fs.utimesSync(lockPath, old, old);
    assert.throws(() => registry.verify(), /worker_registry_lock_timeout/);
    assert.equal(fs.readFileSync(lockPath, 'utf8'), '{partial-lock-metadata');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('snapshot is observational and reports expired leases without appending events', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'worker-snapshot', role: 'tester' });
    s.registry.enqueueTask({ taskId: 'task-snapshot', goal: 'snapshot must not reconcile' });
    s.registry.claimTask({ workerId: 'worker-snapshot' });
    s.advance(6000);
    const file = path.join(s.dir, 'events.jsonl');
    const before = fs.readFileSync(file, 'utf8');
    const snapshot = s.registry.snapshot();
    const after = fs.readFileSync(file, 'utf8');
    assert.equal(snapshot.counts.expiredLeases, 1);
    assert.equal(snapshot.tasks[0].leaseExpired, true);
    assert.equal(after, before);
  } finally { cleanup(s); }
});


test('registry restart recovers idempotency state and preserves completion evidence integrity', () => {
  const s = setup();
  const eventLogPath = path.join(s.dir, 'events.jsonl');
  const options = { eventLogPath, leaseMs: 5000, workerStaleMs: 15000, now: s.clock };
  try {
    s.registry.registerWorker({ workerId: 'restart-worker', role: 'evidence-reviewer', capabilities: ['review'] });
    const input = {
      taskId: 'restart-evidence-task',
      goal: 'recover task state and evidence after process restart',
      requiredCapabilities: ['review'],
      maxAttempts: 2,
      traceId: 'restart-trace'
    };
    assert.equal(s.registry.enqueueTask(input).duplicate, false);

    const afterRestart = createWorkerLeaseRegistry(options);
    assert.equal(afterRestart.verify().ok, true);
    const duplicate = afterRestart.enqueueTask(input);
    assert.equal(duplicate.duplicate, true);
    assert.equal(duplicate.task.status, 'queued');

    const claim = afterRestart.claimTask({ workerId: 'restart-worker' });
    assert.equal(claim.task.taskId, input.taskId);
    const outputSha256 = sha('durable reviewed output');
    const completed = afterRestart.completeTask({
      workerId: 'restart-worker',
      taskId: input.taskId,
      leaseToken: claim.leaseToken,
      fenceGeneration: claim.task.fenceGeneration,
      outputSha256,
      evidenceRef: 'artifacts/restart-evidence.json'
    });
    assert.equal(completed.task.status, 'completed');

    const recovered = createWorkerLeaseRegistry(options);
    assert.equal(recovered.verify().ok, true);
    const task = recovered.snapshot().tasks.find(item => item.taskId === input.taskId);
    assert.equal(task.status, 'completed');
    assert.equal(task.result.outputSha256, outputSha256);
    assert.equal(task.result.evidenceRef, 'artifacts/restart-evidence.json');
    assert.equal(task.result.fenceGeneration, claim.task.fenceGeneration);
    assert.equal(fs.readFileSync(eventLogPath, 'utf8').includes(claim.leaseToken), false);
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

test('high-contention claims across eight independent processes grant exactly one lease', async () => {
  const s = setup();
  try {
    const workers = Array.from({ length: 8 }, (_, index) => 'contender-' + index);
    for (const workerId of workers) s.registry.registerWorker({ workerId, role: 'worker' });
    s.registry.enqueueTask({ taskId: 'contended-task', goal: 'one task must have one owner' });
    const script = [
      "const {createWorkerLeaseRegistry}=require(process.argv[1]);",
      "const r=createWorkerLeaseRegistry({eventLogPath:process.argv[2],leaseMs:5000,workerStaleMs:15000,now:()=>1000000});",
      "const c=r.claimTask({workerId:process.argv[3]});",
      "process.stdout.write(JSON.stringify({taskId:c.task&&c.task.taskId,reason:c.reason||null,fenceGeneration:c.task&&c.task.fenceGeneration}));"
    ].join('');
    const claim = workerId => new Promise((resolve, reject) => {
      const child = require('node:child_process').spawn(process.execPath, [
        '-e', script,
        path.join(__dirname, 'worker-lease-registry.cjs'),
        path.join(s.dir, 'events.jsonl'),
        workerId
      ], { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '', stderr = '';
      child.stdout.on('data', chunk => { stdout += chunk; });
      child.stderr.on('data', chunk => { stderr += chunk; });
      child.on('error', reject);
      child.on('close', code => code === 0 ? resolve(JSON.parse(stdout)) : reject(new Error(stderr || 'contender exited ' + code)));
    });
    const results = await Promise.all(workers.map(claim));
    const winners = results.filter(result => result.taskId === 'contended-task');
    assert.equal(winners.length, 1);
    assert.equal(winners[0].fenceGeneration, 1);
    assert.equal(s.registry.snapshot().counts.leasedTasks, 1);
    assert.equal(s.registry.verify().ok, true);
  } finally { cleanup(s); }
});

test('dead lock owner is reclaimed only after its process has exited and lock is stale', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-worker-dead-lock-owner-'));
  const eventLogPath = path.join(dir, 'events.jsonl');
  const lockPath = eventLogPath + '.lock';
  const registry = createWorkerLeaseRegistry({ eventLogPath, lockTimeoutMs: 100, staleLockMs: 1 });
  let child;
  try {
    child = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
    const deadPid = child.pid;
    child.kill();
    await new Promise(resolve => child.once('close', resolve));
    fs.writeFileSync(lockPath, JSON.stringify({ pid: deadPid, token: 'dead-owner-token', createdAt: Date.now() - 60000 }), { mode: 0o600 });
    assert.equal(registry.verify().ok, true);
    assert.equal(fs.existsSync(lockPath), false);
  } finally {
    if (child && child.exitCode === null) child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('incomplete coordinator journal tail blocks claims without modifying evidence', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'tail-worker', role: 'worker' });
    s.registry.enqueueTask({ taskId: 'tail-task', goal: 'preserve incomplete evidence' });
    const file = path.join(s.dir, 'events.jsonl');
    fs.appendFileSync(file, '{"schema":"partial');
    const before = fs.readFileSync(file);
    assert.throws(() => s.registry.claimTask({ workerId: 'tail-worker' }), /worker_event_incomplete_tail/);
    const verified = s.registry.verify();
    assert.equal(verified.ok, false);
    assert.equal(verified.error, 'worker_event_incomplete_tail');
    assert.deepEqual(fs.readFileSync(file), before);
  } finally { cleanup(s); }
});

test('journal verifier rejects blank lines and noncanonical JSON without rewriting evidence', () => {
  const s = setup();
  try {
    s.registry.registerWorker({ workerId: 'canonical-worker', role: 'auditor' });
    const file = path.join(s.dir, 'events.jsonl');
    const original = fs.readFileSync(file, 'utf8');
    const withBlankLine = original.replace('\n', '\n\n');
    fs.writeFileSync(file, withBlankLine);
    assert.throws(() => s.registry.verify(), /worker_event_blank_line_at_line_2/);
    assert.equal(fs.readFileSync(file, 'utf8'), withBlankLine);

    const noncanonical = original.replace('{', '{ ');
    fs.writeFileSync(file, noncanonical);
    assert.throws(() => s.registry.verify(), /worker_event_noncanonical_at_line_1/);
    assert.equal(fs.readFileSync(file, 'utf8'), noncanonical);
  } finally { cleanup(s); }
});
