'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { createTaskLedger } = require('../LocalOrchestrator/task-ledger.cjs');
const { createReplayQuarantine } = require('../LocalOrchestrator/replay-quarantine.cjs');

const MAX_JOBS = 500;
const MAX_PAYLOAD_BYTES = 16 * 1024;
const MAX_RESULT_BYTES = 64 * 1024;
const MIN_INTERVAL_MS = 60_000;
const MAX_INTERVAL_MS = 365 * 24 * 60 * 60 * 1000;
const STATES = new Set(['scheduled', 'running', 'paused', 'completed', 'failed', 'cancelled', 'quarantined']);

function jsonClone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function assertNoSecretMaterial(value, field = 'value') {
  if (typeof value === 'string') {
    if (/Bearer\s+[^\s,;]+|gh[pousr]_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{12,}/i.test(value)) {
      throw new Error(field + '_contains_secret_material');
    }
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (/(authorization|secret|password|passwd|credential|api[_-]?key|access[_-]?token|refresh[_-]?token)/i.test(key)) {
      throw new Error(field + '_contains_secret_field');
    }
    assertNoSecretMaterial(child, field + '.' + key);
  }
}

function validateJsonObject(value, field, maxBytes) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(field + '_must_be_an_object');
  }
  let serialized;
  try { serialized = JSON.stringify(value); }
  catch { throw new TypeError(field + '_must_be_json_serializable'); }
  if (Buffer.byteLength(serialized, 'utf8') > maxBytes) {
    throw new RangeError(field + '_too_large');
  }
  const clone = JSON.parse(serialized);
  assertNoSecretMaterial(clone, field);
  return clone;
}

function validateSchedule(schedule, nowMs) {
  if (!schedule || typeof schedule !== 'object' || Array.isArray(schedule)) {
    throw new TypeError('schedule_must_be_an_object');
  }
  if (schedule.kind === 'interval') {
    const intervalMs = Number(schedule.intervalMs);
    if (!Number.isSafeInteger(intervalMs) || intervalMs < MIN_INTERVAL_MS || intervalMs > MAX_INTERVAL_MS) {
      throw new RangeError('intervalMs_must_be_60000_to_31536000000');
    }
    return { kind: 'interval', intervalMs, nextRunAtMs: nowMs + intervalMs };
  }
  if (schedule.kind === 'once') {
    const runAtMs = Date.parse(schedule.runAt);
    if (!Number.isFinite(runAtMs) || runAtMs <= nowMs) {
      throw new RangeError('runAt_must_be_a_future_ISO_timestamp');
    }
    return { kind: 'once', intervalMs: null, nextRunAtMs: runAtMs };
  }
  throw new TypeError('unsupported_schedule_kind');
}

function safeError(error) {
  let message;
  try { message = String(error && error.message !== undefined ? error.message : error); }
  catch { message = 'handler_error'; }
  return message
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]')
    .replace(/\b(api[_-]?key|access[_-]?token|refresh[_-]?token|token|password|secret)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1=[REDACTED]')
    .replace(/\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g, '[REDACTED]')
    .replace(/\s+/g, ' ')
    .slice(0, 240);
}

function createTasker(options = {}) {
  const now = options.now || (() => Date.now());
  const handlers = options.handlers || {};
  const handlerEntries = handlers instanceof Map ? handlers : new Map(Object.entries(handlers));
  for (const [id, handler] of handlerEntries) {
    if (!/^[a-z][a-z0-9.-]{1,63}$/.test(id) || typeof handler !== 'function') {
      throw new TypeError('invalid_registered_handler');
    }
  }
  const ledger = options.ledger || createTaskLedger({
    filePath: options.ledgerPath || path.join(__dirname, 'data', 'tasker.jsonl')
  });
  const maxConcurrent = options.maxConcurrent === undefined ? 1 : options.maxConcurrent;
  const retryBaseMs = options.retryBaseMs === undefined ? 5000 : options.retryBaseMs;
  const retryMaxMs = options.retryMaxMs === undefined ? 300000 : options.retryMaxMs;
  const pollIntervalMs = options.pollIntervalMs === undefined ? 1000 : options.pollIntervalMs;
  if (maxConcurrent !== 1) throw new RangeError('v0_1_supports_single_writer_single_worker');
  if (!Number.isSafeInteger(retryBaseMs) || retryBaseMs < 100 || !Number.isSafeInteger(retryMaxMs) || retryMaxMs < retryBaseMs) {
    throw new RangeError('invalid_retry_bounds');
  }
  if (!Number.isSafeInteger(pollIntervalMs) || pollIntervalMs < 250 || pollIntervalMs > 60000) {
    throw new RangeError('pollIntervalMs_must_be_250_to_60000');
  }

  const jobs = new Map(ledger.load().map(job => [job.id, job]));
  const quarantine = options.quarantine || createReplayQuarantine({
    filePath: options.quarantinePath || (options.ledgerPath || path.join(__dirname, 'data', 'tasker.jsonl')) + '.quarantine.jsonl'
  });
  let tickPromise = null;
  const activeControllers = new Map();
  let timer = null;
  let stopped = false;
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};

  function emit(type, job, extra = {}) {
    try { onEvent({ type, job: jsonClone(job), ...extra }); } catch {}
  }

  // A crashed worker is never silently treated as successful. Requeue the
  // idempotent handler with a fresh attempt and an explicit recovery marker.
  for (const job of jobs.values()) {
    if (quarantine.isQuarantined(job.id)) {
      job.state = 'quarantined';
      job.enabled = false;
      job.nextRunAtMs = null;
      job.quarantine = quarantine.get(job.id);
      ledger.save(job);
    } else if (job.state === 'running') {
      job.state = 'scheduled';
      job.attempts = Number(job.attempts || 0) + 1;
      job.nextRunAtMs = now();
      job.lastError = 'process_interrupted_before_completion';
      job.recoveredAt = new Date(now()).toISOString();
      ledger.save(job);
    }
  }

  function save(job) {
    job.updatedAt = new Date(now()).toISOString();
    ledger.save(job);
    jobs.set(job.id, job);
  }

  function publicJob(job) {
    const copy = jsonClone(job);
    if (copy && copy.payload && copy.payload.secret) delete copy.payload.secret;
    return copy;
  }

  function create(input) {
    if (jobs.size >= MAX_JOBS) throw new RangeError('tasker_job_limit_reached');
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('job_must_be_an_object');
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 120) throw new TypeError('job_name_must_be_1_to_120_characters');
    const handlerId = input.handler;
    if (typeof handlerId !== 'string' || !handlerEntries.has(handlerId)) throw new Error('handler_not_registered');
    const payload = validateJsonObject(input.payload || {}, 'payload', MAX_PAYLOAD_BYTES);
    const schedule = validateSchedule(input.schedule, now());
    const maxAttempts = input.maxAttempts === undefined ? 3 : Number(input.maxAttempts);
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) throw new RangeError('maxAttempts_must_be_1_to_5');
    const timestamp = new Date(now()).toISOString();
    const job = {
      id: crypto.randomUUID(),
      name,
      handler: handlerId,
      payload,
      schedule: { kind: schedule.kind, intervalMs: schedule.intervalMs },
      state: 'scheduled',
      enabled: true,
      createdAt: timestamp,
      updatedAt: timestamp,
      nextRunAtMs: schedule.nextRunAtMs,
      lastRunAt: null,
      lastResult: null,
      lastError: null,
      attempts: 0,
      maxAttempts,
      runCount: 0
    };
    save(job);
    emit('job_created', job);
    return publicJob(job);
  }

  function get(id) {
    const job = jobs.get(id);
    return job ? publicJob(job) : null;
  }

  function list() {
    return [...jobs.values()].map(publicJob).sort((a, b) => a.nextRunAtMs - b.nextRunAtMs);
  }

  function pause(id) {
    const job = jobs.get(id);
    if (!job) throw new Error('job_not_found');
    if (job.state !== 'scheduled') throw new Error('job_not_schedulable');
    job.state = 'paused';
    job.enabled = false;
    save(job);
    emit('job_paused', job);
    return publicJob(job);
  }

  function resume(id) {
    const job = jobs.get(id);
    if (!job) throw new Error('job_not_found');
    if (job.state === 'quarantined' || quarantine.isQuarantined(id)) throw new Error('job_quarantined');
    if (job.state !== 'paused') throw new Error('job_not_paused');
    if (job.schedule.kind === 'once' && job.nextRunAtMs <= now()) throw new Error('one_time_schedule_expired');
    job.state = 'scheduled';
    job.enabled = true;
    save(job);
    emit('job_resumed', job);
    return publicJob(job);
  }

  function cancel(id) {
    const job = jobs.get(id);
    if (!job) throw new Error('job_not_found');
    if (job.state === 'quarantined' || quarantine.isQuarantined(id)) throw new Error('job_quarantined');
    if (job.state === 'running') throw new Error('job_running_cannot_be_cancelled');
    if (['completed', 'cancelled'].includes(job.state)) throw new Error('job_not_cancellable');
    job.state = 'cancelled';
    job.enabled = false;
    save(job);
    emit('job_cancelled', job);
    return publicJob(job);
  }

  function quarantineJob(id, details = {}) {
    const job = jobs.get(id);
    if (!job) throw new Error('job_not_found');
    const record = quarantine.quarantine({
      id,
      reason: details.reason || 'operator_or_replay_quarantine',
      expectedHash: details.expectedHash || null,
      actualHash: details.actualHash || null,
      metadata: details.metadata || { jobId: id }
    });
    const controller = activeControllers.get(id);
    if (controller && !controller.signal.aborted) controller.abort(new Error('job_quarantined'));
    job.state = 'quarantined';
    job.enabled = false;
    job.nextRunAtMs = null;
    job.quarantine = record;
    save(job);
    emit('job_quarantined', job, { reason: record.reason });
    return publicJob(job);
  }

  function listQuarantined() {
    return quarantine.list();
  }

  async function execute(job) {
    if (quarantine.isQuarantined(job.id)) {
      job.state = 'quarantined';
      job.enabled = false;
      job.nextRunAtMs = null;
      job.quarantine = quarantine.get(job.id);
      save(job);
      emit('job_quarantined', job, { reason: job.quarantine.reason });
      return;
    }
    const handler = handlerEntries.get(job.handler);
    const dueAtMs = job.nextRunAtMs;
    const attempt = Number(job.attempts || 0) + 1;
    const controller = new AbortController();
    activeControllers.set(job.id, controller);
    job.state = 'running';
    job.attempts = attempt;
    job.lastError = null;
    job.lastStartedAt = new Date(now()).toISOString();
    save(job);
    emit('job_started', job, { attempt });

    try {
      const result = await handler(jsonClone(job.payload), {
        job: publicJob(job),
        previousResult: jsonClone(job.lastResult),
        attempt,
        idempotencyKey: job.id + ':' + dueAtMs + ':' + attempt,
        signal: controller.signal
      });
      if (quarantine.isQuarantined(job.id)) {
        job.state = 'quarantined';
        job.enabled = false;
        job.nextRunAtMs = null;
        job.quarantine = quarantine.get(job.id);
        save(job);
        emit('job_quarantined', job, { reason: job.quarantine.reason });
        return;
      }
      const safeResult = validateJsonObject(result === undefined ? {} : result, 'handler_result', MAX_RESULT_BYTES);
      const completedAt = now();
      job.lastRunAt = new Date(completedAt).toISOString();
      job.lastResult = safeResult;
      job.lastError = null;
      job.runCount += 1;
      job.attempts = 0;
      if (job.schedule.kind === 'once') {
        job.state = 'completed';
        job.enabled = false;
        job.nextRunAtMs = null;
      } else {
        let next = dueAtMs + job.schedule.intervalMs;
        let skippedIntervals = 0;
        while (next <= completedAt) {
          next += job.schedule.intervalMs;
          skippedIntervals += 1;
        }
        job.state = 'scheduled';
        job.nextRunAtMs = next;
        save(job);
        emit('job_succeeded', job, { skippedIntervals, changeDetected: safeResult.changed === true, baselineEstablished: safeResult.baselineEstablished === true });
        return;
      }
      save(job);
      emit('job_succeeded', job, { skippedIntervals: 0, changeDetected: safeResult.changed === true, baselineEstablished: safeResult.baselineEstablished === true });
    } catch (error) {
      if (quarantine.isQuarantined(job.id)) {
        job.state = 'quarantined';
        job.enabled = false;
        job.nextRunAtMs = null;
        job.quarantine = quarantine.get(job.id);
        save(job);
        emit('job_quarantined', job, { reason: job.quarantine.reason });
        return;
      }
      const failedAt = now();
      job.lastRunAt = new Date(failedAt).toISOString();
      job.lastError = safeError(error);
      if (attempt >= job.maxAttempts) {
        job.state = 'failed';
        job.enabled = false;
        job.nextRunAtMs = null;
      } else {
        job.state = 'scheduled';
        job.nextRunAtMs = failedAt + Math.min(retryBaseMs * (2 ** (attempt - 1)), retryMaxMs);
      }
      save(job);
      emit('job_failed', job, { attempt, retrying: job.state === 'scheduled' });
    } finally {
      activeControllers.delete(job.id);
    }
  }

  async function tick() {
    if (tickPromise) return tickPromise;
    tickPromise = (async () => {
      const due = [...jobs.values()]
        .filter(job => job.state === 'scheduled' && job.enabled && job.nextRunAtMs <= now())
        .sort((a, b) => a.nextRunAtMs - b.nextRunAtMs);
      for (const job of due) {
        if (stopped) break;
        await execute(job);
      }
      return list();
    })();
    try { return await tickPromise; }
    finally { tickPromise = null; }
  }

  function start() {
    if (timer) return;
    stopped = false;
    void tick();
    timer = setInterval(() => { void tick(); }, pollIntervalMs);
    if (typeof timer.unref === 'function') timer.unref();
  }

  async function stop() {
    stopped = true;
    if (timer) clearInterval(timer);
    timer = null;
    if (tickPromise) await tickPromise;
  }

  async function runNow(id) {
    const job = jobs.get(id);
    if (!job) throw new Error('job_not_found');
    if (job.state !== 'scheduled' || !job.enabled) throw new Error('job_not_schedulable');
    job.nextRunAtMs = now();
    save(job);
    await tick();
    return get(id);
  }

  return Object.freeze({ create, get, list, pause, resume, cancel, quarantine: quarantineJob, listQuarantined, tick, start, stop, runNow });
}

module.exports = { createTasker, validateSchedule, safeError, MIN_INTERVAL_MS, MAX_INTERVAL_MS, STATES };
