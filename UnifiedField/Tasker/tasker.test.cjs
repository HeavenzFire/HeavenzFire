'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createTasker, MIN_INTERVAL_MS } = require('./tasker.cjs');

function withTasker(options, run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-tasker-'));
  const tasker = createTasker({ ledgerPath: path.join(dir, 'jobs.jsonl'), ...options });
  return Promise.resolve().then(() => run(tasker, dir)).finally(async () => {
    await tasker.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

test('creates only jobs bound to registered handlers and persists them', async () => {
  await withTasker({
    now: () => 1_800_000_000_000,
    handlers: { 'test.echo': async payload => ({ echoed: payload.value }) }
  }, async (tasker, dir) => {
    const job = tasker.create({
      name: 'Persisted test',
      handler: 'test.echo',
      payload: { value: 'hello' },
      schedule: { kind: 'interval', intervalMs: MIN_INTERVAL_MS }
    });
    assert.equal(job.state, 'scheduled');
    assert.equal(job.enabled, true);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'jobs.jsonl'), 'utf8').trim().split('\n').at(-1)).task.id, job.id);
    const reopened = createTasker({
      ledgerPath: path.join(dir, 'jobs.jsonl'),
      now: () => 1_800_000_000_000,
      handlers: { 'test.echo': async payload => ({ echoed: payload.value }) }
    });
    assert.equal(reopened.get(job.id).name, 'Persisted test');
    await reopened.stop();
  });
});

test('runs a due one-time job exactly once and marks it completed', async () => {
  let now = 1_800_000_000_000;
  let calls = 0;
  await withTasker({
    now: () => now,
    handlers: { 'test.once': async () => ({ call: ++calls }) }
  }, async tasker => {
    const job = tasker.create({
      name: 'One time',
      handler: 'test.once',
      schedule: { kind: 'once', runAt: new Date(now + 1000).toISOString() }
    });
    now += 1000;
    await tasker.tick();
    assert.equal(calls, 1);
    assert.equal(tasker.get(job.id).state, 'completed');
    await tasker.tick();
    assert.equal(calls, 1);
  });
});

test('interval jobs schedule from the prior due time and skip missed intervals', async () => {
  let now = 1_800_000_000_000;
  await withTasker({
    now: () => now,
    handlers: { 'test.interval': async () => ({ ok: true }) }
  }, async tasker => {
    const job = tasker.create({
      name: 'Interval',
      handler: 'test.interval',
      schedule: { kind: 'interval', intervalMs: MIN_INTERVAL_MS }
    });
    now += MIN_INTERVAL_MS * 4 + 1;
    await tasker.tick();
    const result = tasker.get(job.id);
    assert.equal(result.runCount, 1);
    assert.equal(result.nextRunAtMs, now + MIN_INTERVAL_MS - 1);
  });
});

test('retries transient failures with bounded exponential backoff then disables', async () => {
  let now = 1_800_000_000_000;
  let calls = 0;
  await withTasker({
    now: () => now,
    retryBaseMs: 100,
    retryMaxMs: 400,
    handlers: { 'test.fail': async () => { calls += 1; throw new Error('token=fixture-secret'); } }
  }, async tasker => {
    const job = tasker.create({
      name: 'Retry',
      handler: 'test.fail',
      maxAttempts: 2,
      schedule: { kind: 'interval', intervalMs: MIN_INTERVAL_MS }
    });
    now += MIN_INTERVAL_MS;
    await tasker.tick();
    assert.equal(tasker.get(job.id).state, 'scheduled');
    assert.equal(tasker.get(job.id).lastError.includes('fixture-secret'), false);
    now = tasker.get(job.id).nextRunAtMs;
    await tasker.tick();
    assert.equal(calls, 2);
    assert.equal(tasker.get(job.id).state, 'failed');
    assert.equal(tasker.get(job.id).enabled, false);
  });
});

test('pause, resume, cancel, and run-now enforce lifecycle states', async () => {
  let now = 1_800_000_000_000;
  let calls = 0;
  await withTasker({
    now: () => now,
    handlers: { 'test.lifecycle': async () => ({ calls: ++calls }) }
  }, async tasker => {
    const job = tasker.create({
      name: 'Lifecycle',
      handler: 'test.lifecycle',
      schedule: { kind: 'interval', intervalMs: MIN_INTERVAL_MS }
    });
    tasker.pause(job.id);
    await assert.rejects(tasker.runNow(job.id), /not_schedulable/);
    tasker.resume(job.id);
    await tasker.runNow(job.id);
    assert.equal(calls, 1);
    assert.equal(tasker.get(job.id).state, 'scheduled');
    tasker.cancel(job.id);
    assert.equal(tasker.get(job.id).state, 'cancelled');
    assert.throws(() => tasker.resume(job.id), /not_paused/);
  });
});

test('recovery marks an interrupted running job and makes it due for a safe retry', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-tasker-recovery-'));
  const file = path.join(dir, 'jobs.jsonl');
  const first = createTasker({ ledgerPath: file, handlers: { 'test.recover': async () => ({}) } });
  const job = first.create({
    name: 'Interrupted',
    handler: 'test.recover',
    schedule: { kind: 'interval', intervalMs: MIN_INTERVAL_MS }
  });
  const ledger = require('../LocalOrchestrator/task-ledger.cjs').createTaskLedger({ filePath: file });
  const interrupted = { ...job, state: 'running', attempts: 1, nextRunAtMs: Date.now() };
  ledger.save(interrupted);
  await first.stop();
  const recovered = createTasker({ ledgerPath: file, handlers: { 'test.recover': async () => ({ recovered: true }) } });
  assert.equal(recovered.get(job.id).state, 'scheduled');
  assert.equal(recovered.get(job.id).lastError, 'process_interrupted_before_completion');
  await recovered.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('rejects unsafe schedules, payloads, and unregistered handlers', async () => {
  await withTasker({ handlers: { 'test.valid': async () => ({}) } }, async tasker => {
    assert.throws(() => tasker.create({ name: 'bad', handler: 'test.missing', schedule: { kind: 'interval', intervalMs: MIN_INTERVAL_MS } }), /handler_not_registered/);
    assert.throws(() => tasker.create({ name: 'bad', handler: 'test.valid', schedule: { kind: 'interval', intervalMs: 1000 } }), /intervalMs_must/);
    assert.throws(() => tasker.create({ name: 'bad', handler: 'test.valid', payload: { text: 'x'.repeat(20000) }, schedule: { kind: 'interval', intervalMs: MIN_INTERVAL_MS } }), /payload_too_large/);
    assert.throws(() => tasker.create({ name: 'bad', handler: 'test.valid', payload: { apiKey: 'do-not-persist' }, schedule: { kind: 'interval', intervalMs: MIN_INTERVAL_MS } }), /secret_field/);
    assert.throws(() => tasker.create({ name: 'bad', handler: 'test.valid', payload: { note: 'Bearer do-not-persist' }, schedule: { kind: 'interval', intervalMs: MIN_INTERVAL_MS } }), /secret_material/);
    assert.throws(() => tasker.create({ name: 'bad', handler: 'test.valid', schedule: { kind: 'once', runAt: 'yesterday' } }), /runAt_must/);
  });
});

test('one-time jobs cannot be resumed after their deadline', async () => {
  let now = 1_800_000_000_000;
  await withTasker({ now: () => now, handlers: { 'test.once': async () => ({}) } }, async tasker => {
    const job = tasker.create({
      name: 'Expiring',
      handler: 'test.once',
      schedule: { kind: 'once', runAt: new Date(now + 1000).toISOString() }
    });
    tasker.pause(job.id);
    now += 2000;
    assert.throws(() => tasker.resume(job.id), /one_time_schedule_expired/);
  });
});

test('handler errors are sanitized and capped', async () => {
  let now = 1_800_000_000_000;
  await withTasker({
    now: () => now,
    retryBaseMs: 100,
    retryMaxMs: 100,
    handlers: { 'test.secret': async () => { throw new Error('Authorization: Bearer secret-value token=hidden-value'); } }
  }, async tasker => {
    const job = tasker.create({
      name: 'Redaction',
      handler: 'test.secret',
      maxAttempts: 1,
      schedule: { kind: 'interval', intervalMs: MIN_INTERVAL_MS }
    });
    now += MIN_INTERVAL_MS;
    await tasker.tick();
    const result = tasker.get(job.id);
    assert.equal(result.state, 'failed');
    assert.equal(result.lastError.includes('secret-value'), false);
    assert.equal(result.lastError.includes('hidden-value'), false);
  });
});


test('running jobs cannot be cancelled until handler abort support exists', async () => {
  let now = 1_800_000_000_000;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await withTasker({
    now: () => now,
    handlers: { 'test.running': async () => { await gate; return { done: true }; } }
  }, async tasker => {
    const job = tasker.create({
      name: 'Running cancellation boundary',
      handler: 'test.running',
      schedule: { kind: 'interval', intervalMs: MIN_INTERVAL_MS }
    });
    now += MIN_INTERVAL_MS;
    const run = tasker.tick();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(tasker.get(job.id).state, 'running');
    assert.throws(() => tasker.cancel(job.id), /job_running_cannot_be_cancelled/);
    release();
    await run;
    assert.equal(tasker.get(job.id).state, 'scheduled');
  });
});

test('production Tasker quarantine persists across restart and blocks dispatch', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-tasker-quarantine-'));
  const ledgerPath = path.join(dir, 'jobs.jsonl');
  const quarantinePath = path.join(dir, 'quarantine.jsonl');
  let now = 1_800_000_000_000;
  let calls = 0;
  try {
    const first = createTasker({
      ledgerPath, quarantinePath, now: () => now,
      handlers: { 'test.quarantine': async () => ({ calls: ++calls }) }
    });
    const job = first.create({
      name: 'Quarantine before dispatch',
      handler: 'test.quarantine',
      schedule: { kind: 'interval', intervalMs: MIN_INTERVAL_MS }
    });
    const quarantined = first.quarantine(job.id, { reason: 'state_hash_divergence', expectedHash: 'a', actualHash: 'b' });
    assert.equal(quarantined.state, 'quarantined');
    await first.stop();

    const reopened = createTasker({
      ledgerPath, quarantinePath, now: () => now,
      handlers: { 'test.quarantine': async () => ({ calls: ++calls }) }
    });
    now += MIN_INTERVAL_MS * 2;
    await reopened.tick();
    assert.equal(reopened.get(job.id).state, 'quarantined');
    assert.equal(reopened.get(job.id).enabled, false);
    assert.equal(reopened.listQuarantined().length, 1);
    assert.equal(calls, 0);
    assert.throws(() => reopened.resume(job.id), /job_quarantined/);
    assert.throws(() => reopened.cancel(job.id), /job_quarantined/);
    await reopened.stop();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('quarantining a running job signals its registered handler and prevents retry', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-tasker-abort-'));
  let now = 1_800_000_000_000;
  let observedAbort = false;
  let started;
  const startedGate = new Promise(resolve => { started = resolve; });
  try {
    const tasker = createTasker({
      ledgerPath: path.join(dir, 'jobs.jsonl'),
      quarantinePath: path.join(dir, 'quarantine.jsonl'),
      now: () => now,
      handlers: {
        'test.abort': async (_payload, context) => {
          started();
          await new Promise(resolve => context.signal.addEventListener('abort', resolve, { once: true }));
          observedAbort = context.signal.aborted;
          throw new Error('aborted');
        }
      }
    });
    const job = tasker.create({
      name: 'Abort on quarantine', handler: 'test.abort',
      schedule: { kind: 'interval', intervalMs: MIN_INTERVAL_MS }
    });
    now += MIN_INTERVAL_MS;
    const run = tasker.tick();
    await startedGate;
    tasker.quarantine(job.id, { reason: 'replay_divergence' });
    await run;
    assert.equal(observedAbort, true);
    assert.equal(tasker.get(job.id).state, 'quarantined');
    assert.equal(tasker.get(job.id).enabled, false);
    await tasker.stop();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
