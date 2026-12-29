'use strict';

// Durable local worker/task lease registry. This module coordinates processes
// sharing one filesystem; it is not a distributed database or a cloud endpoint.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA = 'heavenzfire.worker-lease-event.v1';
const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const HASH_RE = /^[a-f0-9]{64}$/;
const MAX_EVENT_BYTES = 256 * 1024;

function text(value, field, max = 4000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new TypeError(field + '_invalid');
  return value.trim();
}
function id(value, field) {
  const result = text(value, field, 128);
  if (!ID_RE.test(result)) throw new TypeError(field + '_invalid');
  return result;
}
function integer(value, field, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(field + '_out_of_range');
  return value;
}
function hash(value, field) {
  if (typeof value !== 'string' || !HASH_RE.test(value)) throw new TypeError(field + '_must_be_sha256');
  return value;
}
function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}
function digest(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function compareText(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
function processIsAlive(pid) {
  if (!Number.isInteger(pid) || pid < 1) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error && error.code === 'EPERM'; }
}

function createWorkerLeaseRegistry({
  eventLogPath,
  leaseMs = 30000,
  workerStaleMs = 90000,
  lockTimeoutMs = 5000,
  staleLockMs = 30000,
  now,
  clock,
  randomToken = () => crypto.randomBytes(32).toString('base64url')
} = {}) {
  if (typeof eventLogPath !== 'string' || !eventLogPath) throw new TypeError('event_log_path_required');
  if (clock !== undefined && (!clock || typeof clock.now !== 'function')) throw new TypeError('logical_clock_invalid');
  const readNow = clock ? () => clock.now() : (now === undefined ? Date.now : now);
  if (typeof readNow !== 'function') throw new TypeError('clock_source_invalid');
  integer(leaseMs, 'lease_ms', 1000, 15 * 60 * 1000);
  integer(workerStaleMs, 'worker_stale_ms', leaseMs, 24 * 60 * 60 * 1000);
  const target = path.resolve(eventLogPath);
  const lockPath = target + '.lock';
  const payloadDir = target + '.payloads';
  fs.mkdirSync(path.dirname(target), { recursive: true });

  function withLock(fn) {
    const started = readNow();
    let fd, token;
    while (fd === undefined) {
      token = crypto.randomUUID();
      try {
        fd = fs.openSync(lockPath, 'wx', 0o600);
        fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, token, createdAt: readNow() }));
        fs.fsyncSync(fd);
      } catch (error) {
        if (fd !== undefined) { try { fs.closeSync(fd); } catch {} fd = undefined; }
        const contention = error && ['EEXIST', 'EPERM', 'EACCES'].includes(error.code);
        if (!contention) throw error;
        if (!fs.existsSync(lockPath)) continue;
        try {
          const stat = fs.lstatSync(lockPath);
          if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 4096) {
            throw new Error('worker_registry_lock_invalid');
          }
          const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
          if (!lock || !Number.isSafeInteger(lock.pid) || lock.pid < 1 ||
              typeof lock.token !== 'string' || !lock.token || !Number.isFinite(lock.createdAt)) {
            throw new Error('worker_registry_lock_invalid');
          }
          if (readNow() - lock.createdAt > staleLockMs && !processIsAlive(lock.pid)) fs.unlinkSync(lockPath);
        } catch (readError) {
          if (readError && readError.code === 'ENOENT') continue;
          // Malformed or unsafe locks have no trustworthy owner identity and are never stolen.
        }
        if (readNow() - started >= lockTimeoutMs) throw new Error('worker_registry_lock_timeout');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      }
    }
    try { return fn(); }
    finally {
      try { fs.closeSync(fd); } catch {}
      try { const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8')); if (lock.token === token) fs.unlinkSync(lockPath); } catch {}
    }
  }

  function readEvents() {
    if (!fs.existsSync(target)) return [];
    const buffer = fs.readFileSync(target);
    if (!buffer.length) return [];
    const lastNewline = buffer.lastIndexOf(0x0a);
    if (lastNewline !== buffer.length - 1) {
      // An audit verifier must never repair evidence as a side effect. Preserve
      // the original bytes and fail closed until an operator performs an
      // explicitly reviewed recovery procedure.
      const error = new Error('worker_event_incomplete_tail');
      error.code = 'worker_event_incomplete_tail';
      error.completeEventCount = buffer.subarray(0, lastNewline + 1).toString('utf8').split('\n').filter(Boolean).length;
      error.incompleteTailBytes = buffer.length - (lastNewline + 1);
      throw error;
    }
    const lines = buffer.toString('utf8').slice(0, -1).split('\n');
    const events = [];
    let previousHash = '0'.repeat(64);
    for (let index = 0; index < lines.length; index++) {
      if (!lines[index]) throw new Error('worker_event_blank_line_at_line_' + (index + 1));
      if (Buffer.byteLength(lines[index]) > MAX_EVENT_BYTES) throw new Error('worker_event_too_large_at_line_' + (index + 1));
      let event;
      try { event = JSON.parse(lines[index]); } catch { throw new Error('worker_event_corrupt_at_line_' + (index + 1)); }
      if (JSON.stringify(event) !== lines[index]) throw new Error('worker_event_noncanonical_at_line_' + (index + 1));
      if (!event || event.schema !== SCHEMA || event.seq !== index + 1 || event.previousHash !== previousHash ||
          typeof event.eventId !== 'string' || typeof event.type !== 'string' || typeof event.at !== 'string' ||
          !HASH_RE.test(event.eventHash || '')) throw new Error('worker_event_chain_invalid_at_line_' + (index + 1));
      const unsigned = { ...event }; delete unsigned.eventHash;
      if (digest(canonical(unsigned)) !== event.eventHash) throw new Error('worker_event_hash_mismatch_at_line_' + (index + 1));
      previousHash = event.eventHash;
      events.push(event);
    }
    return events;
  }

  function persistTaskPayload(taskId, goal, inputSha256) {
    if (digest(goal) !== inputSha256) throw new Error('task_payload_hash_mismatch');
    fs.mkdirSync(payloadDir, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(payloadDir, 0o700); } catch {}
    const directoryStat = fs.lstatSync(payloadDir);
    if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) throw new Error('task_payload_directory_unsafe');
    const payloadRef = digest(taskId);
    const file = path.join(payloadDir, payloadRef + '.json');
    const content = JSON.stringify({ schema: 'heavenzfire.worker-task-payload.v1', taskId, inputSha256, goal });
    try {
      const fd = fs.openSync(file, 'wx', 0o600);
      try { fs.writeFileSync(fd, content); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      try { fs.chmodSync(file, 0o600); } catch {}
    } catch (error) {
      if (!error || error.code !== 'EEXIST') throw error;
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 128 * 1024) throw new Error('task_payload_file_unsafe');
      const existing = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!existing || existing.schema !== 'heavenzfire.worker-task-payload.v1' ||
          existing.taskId !== taskId || existing.inputSha256 !== inputSha256 || existing.goal !== goal) {
        throw new Error('task_idempotency_conflict');
      }
    }
    return payloadRef;
  }

  function loadTaskPayload(task) {
    if (typeof task.goal === 'string') return task.goal; // Legacy journal compatibility.
    if (typeof task.payloadRef !== 'string' || !HASH_RE.test(task.payloadRef)) throw new Error('task_payload_reference_missing');
    const file = path.join(payloadDir, task.payloadRef + '.json');
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 128 * 1024) throw new Error('task_payload_file_unsafe');
    const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!payload || payload.schema !== 'heavenzfire.worker-task-payload.v1' ||
        payload.taskId !== task.taskId || payload.inputSha256 !== task.inputSha256 ||
        typeof payload.goal !== 'string' || digest(payload.goal) !== task.inputSha256) {
      throw new Error('task_payload_integrity_invalid');
    }
    return payload.goal;
  }

  function append(events, type, payload, context = {}) {
    const previousHash = events.length ? events[events.length - 1].eventHash : '0'.repeat(64);
    const seq = events.length + 1;
    // Event identity is content/sequence-derived; lock tokens and lease capability
    // tokens remain cryptographically random and are deliberately not scheduler RNG.
    const eventId = digest(canonical({ schema: SCHEMA, seq, previousHash, type, payload: payload || {} })).slice(0, 32);
    const unsigned = {
      schema: SCHEMA, seq, eventId,
      type, at: new Date(readNow()).toISOString(), previousHash,
      traceId: context.traceId || context.correlationId || eventId,
      correlationId: context.correlationId || null,
      causationId: context.causationId || (events.length ? events[events.length - 1].eventId : null),
      ...payload
    };
    const event = { ...unsigned, eventHash: digest(canonical(unsigned)) };
    const line = JSON.stringify(event) + '\n';
    if (Buffer.byteLength(line) > MAX_EVENT_BYTES) throw new Error('worker_event_too_large');
    const fd = fs.openSync(target, 'a', 0o600);
    try {
      const data = Buffer.from(line);
      let offset = 0;
      while (offset < data.length) offset += fs.writeSync(fd, data, offset, data.length - offset);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    events.push(event);
    return event;
  }

  function project(events) {
    const workers = new Map(), tasks = new Map();
    for (const event of events) {
      const p = event.payload || {};
      if (event.type === 'worker_registered') {
        workers.set(p.workerId, { workerId: p.workerId, role: p.role, backend: p.backend, capabilities: p.capabilities, registeredAt: event.at, lastSeenAt: event.at, metadata: p.metadata || {} });
      } else if (event.type === 'worker_heartbeat') {
        const worker = workers.get(p.workerId); if (worker) worker.lastSeenAt = event.at;
      } else if (event.type === 'task_enqueued') {
        tasks.set(p.taskId, { taskId: p.taskId, goal: p.goal, payloadRef: p.payloadRef, inputSha256: p.inputSha256, requiredCapabilities: p.requiredCapabilities, priority: p.priority, maxAttempts: p.maxAttempts, status: 'queued', attempts: 0, fenceGeneration: 0, createdAt: event.at, updatedAt: event.at, traceId: event.traceId || null, correlationId: event.correlationId || null, lease: null, result: null, error: null });
      } else if (event.type === 'lease_claimed') {
        const task = tasks.get(p.taskId), worker = workers.get(p.workerId);
        const fenceGeneration = p.fenceGeneration === undefined ? p.attempt : p.fenceGeneration;
        if (!task || task.status !== 'queued' || !worker || worker.currentTaskId || p.attempt !== task.attempts + 1 ||
            !Number.isSafeInteger(fenceGeneration) || fenceGeneration !== task.fenceGeneration + 1) {
          throw new Error('worker_event_fencing_invalid');
        }
        task.status = 'leased'; task.attempts = p.attempt; task.fenceGeneration = fenceGeneration; task.updatedAt = event.at;
        task.lease = { workerId: p.workerId, fenceGeneration, tokenHash: p.tokenHash, expiresAt: p.expiresAt, heartbeatAt: event.at }; task.error = null;
        worker.lastSeenAt = event.at; worker.currentTaskId = p.taskId;
      } else if (event.type === 'lease_heartbeat') {
        const task = tasks.get(p.taskId), worker = workers.get(p.workerId);
        const fenceGeneration = p.fenceGeneration === undefined && task && task.lease ? task.lease.fenceGeneration : p.fenceGeneration;
        if (!task || task.status !== 'leased' || !task.lease || !worker || task.lease.workerId !== p.workerId || fenceGeneration !== task.lease.fenceGeneration) {
          throw new Error('worker_event_fencing_invalid');
        }
        task.lease.expiresAt = p.expiresAt; task.lease.heartbeatAt = event.at; task.updatedAt = event.at;
        worker.lastSeenAt = event.at;
      } else if (event.type === 'task_completed') {
        const task = tasks.get(p.taskId), worker = workers.get(p.workerId);
        const fenceGeneration = p.fenceGeneration === undefined && task && task.lease ? task.lease.fenceGeneration : p.fenceGeneration;
        if (!task || task.status !== 'leased' || !task.lease || !worker || task.lease.workerId !== p.workerId || fenceGeneration !== task.lease.fenceGeneration) {
          throw new Error('worker_event_fencing_invalid');
        }
        task.status = 'completed'; task.updatedAt = event.at; task.lease = null; task.result = { outputSha256: p.outputSha256, evidenceRef: p.evidenceRef || null, fenceGeneration };
        worker.lastSeenAt = event.at; delete worker.currentTaskId;
      } else if (event.type === 'task_failed') {
        const task = tasks.get(p.taskId), worker = workers.get(p.workerId);
        const fenceGeneration = p.fenceGeneration === undefined && task && task.lease ? task.lease.fenceGeneration : p.fenceGeneration;
        if (!task || task.status !== 'leased' || !task.lease || !worker || task.lease.workerId !== p.workerId || fenceGeneration !== task.lease.fenceGeneration) {
          throw new Error('worker_event_fencing_invalid');
        }
        task.status = p.retry ? 'queued' : 'failed'; task.updatedAt = event.at; task.lease = null; task.error = p.reason;
        worker.lastSeenAt = event.at; delete worker.currentTaskId;
      } else if (event.type === 'lease_expired') {
        const task = tasks.get(p.taskId), worker = workers.get(p.workerId);
        const fenceGeneration = p.fenceGeneration === undefined && task && task.lease ? task.lease.fenceGeneration : p.fenceGeneration;
        if (!task || task.status !== 'leased' || !task.lease || !worker || task.lease.workerId !== p.workerId || fenceGeneration !== task.lease.fenceGeneration) {
          throw new Error('worker_event_fencing_invalid');
        }
        task.status = p.retry ? 'queued' : 'failed'; task.updatedAt = event.at; task.lease = null; task.error = 'lease_expired';
        delete worker.currentTaskId;
      } else {
        throw new Error('worker_event_type_unknown:' + event.type);
      }
    }
    return { workers, tasks };
  }

  function expire(events, state) {
    const timestamp = readNow();
    for (const task of [...state.tasks.values()].sort((a, b) => compareText(a.taskId, b.taskId))) {
      if (task.status !== 'leased' || !task.lease || Date.parse(task.lease.expiresAt) > timestamp) continue;
      const retry = task.attempts < task.maxAttempts;
      append(events, 'lease_expired', { payload: { taskId: task.taskId, workerId: task.lease.workerId, fenceGeneration: task.lease.fenceGeneration, retry } }, { traceId: task.traceId, correlationId: task.correlationId });
    }
    return project(events);
  }

  function safeWorker(worker) {
    return { workerId: worker.workerId, role: worker.role, backend: worker.backend, capabilities: worker.capabilities, registeredAt: worker.registeredAt, lastSeenAt: worker.lastSeenAt, status: worker.currentTaskId ? 'active' : (readNow() - Date.parse(worker.lastSeenAt) > workerStaleMs ? 'offline' : 'idle'), currentTaskId: worker.currentTaskId || null, metadata: worker.metadata };
  }
  function publicTask(task) {
    return { taskId: task.taskId, inputSha256: task.inputSha256, requiredCapabilities: task.requiredCapabilities, priority: task.priority, maxAttempts: task.maxAttempts, attempts: task.attempts, fenceGeneration: task.fenceGeneration, status: task.status, createdAt: task.createdAt, updatedAt: task.updatedAt, lease: task.lease ? { workerId: task.lease.workerId, fenceGeneration: task.lease.fenceGeneration, expiresAt: task.lease.expiresAt, heartbeatAt: task.lease.heartbeatAt } : null, leaseExpired: Boolean(task.lease && Date.parse(task.lease.expiresAt) <= readNow()), result: task.result, error: task.error, traceId: task.traceId || null, correlationId: task.correlationId || null };
  }
  function workerTask(task, resolvedGoal) {
    return { ...publicTask(task), goal: resolvedGoal === undefined ? loadTaskPayload(task) : resolvedGoal };
  }
  function verifyLease(task, workerId, token, fenceGeneration) {
    if (!task || task.status !== 'leased' || !task.lease || task.lease.workerId !== workerId ||
        !Number.isSafeInteger(fenceGeneration) || fenceGeneration !== task.lease.fenceGeneration) return false;
    if (Date.parse(task.lease.expiresAt) <= readNow()) return false;
    if (typeof token !== 'string' || token.length < 32 || token.length > 256) return false;
    const actual = Buffer.from(digest(token)), expected = Buffer.from(task.lease.tokenHash);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  }
  function expireAndProject(events) {
    let state = project(events);
    state = expire(events, state);
    return state;
  }

  function registerWorker(input) {
    const workerId = id(input && input.workerId, 'worker_id');
    const role = text(input.role, 'role', 100);
    const backend = text(input.backend || 'unspecified', 'backend', 100);
    const capabilities = Array.isArray(input.capabilities) ? [...new Set(input.capabilities.map((v) => text(v, 'capability', 80)))].sort() : [];
    if (capabilities.length > 64) throw new RangeError('too_many_capabilities');
    const metadata = input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata) ? JSON.parse(JSON.stringify(input.metadata)) : {};
    if (Buffer.byteLength(JSON.stringify(metadata)) > 4096) throw new RangeError('worker_metadata_too_large');
    return withLock(() => {
      const events = readEvents(), state = expireAndProject(events), existing = state.workers.get(workerId);
      if (existing) {
        if (existing.role !== role || existing.backend !== backend || canonical(existing.capabilities) !== canonical(capabilities)) throw new Error('worker_identity_conflict');
        append(events, 'worker_heartbeat', { payload: { workerId } });
        return { ok: true, duplicate: true, worker: safeWorker(project(events).workers.get(workerId)) };
      }
      append(events, 'worker_registered', { payload: { workerId, role, backend, capabilities, metadata } });
      return { ok: true, duplicate: false, worker: safeWorker(project(events).workers.get(workerId)) };
    });
  }

  function heartbeatWorker(input) {
    const workerId = id(input && input.workerId, 'worker_id');
    return withLock(() => {
      const events = readEvents(), state = expireAndProject(events), worker = state.workers.get(workerId);
      if (!worker) throw new Error('worker_not_registered');
      append(events, 'worker_heartbeat', { payload: { workerId } });
      return { ok: true, worker: safeWorker(project(events).workers.get(workerId)) };
    });
  }

  function enqueueTask(input) {
    const taskId = id(input && input.taskId, 'task_id');
    const goal = text(input.goal, 'goal', 12000);
    const inputSha256 = input.inputSha256 ? hash(input.inputSha256, 'input_sha256') : digest(goal);
    if (digest(goal) !== inputSha256) throw new Error('task_payload_hash_mismatch');

    const correlationId = input.correlationId == null ? null : id(input.correlationId, 'correlation_id');
    const traceId = input.traceId == null ? null : id(input.traceId, 'trace_id');
    const priority = integer(input.priority === undefined ? 0 : input.priority, 'priority', -1000, 1000);
    const maxAttempts = integer(input.maxAttempts === undefined ? 3 : input.maxAttempts, 'max_attempts', 1, 10);
    const requiredCapabilities = Array.isArray(input.requiredCapabilities) ? [...new Set(input.requiredCapabilities.map(v => text(v, 'required_capability', 80)))].sort() : [];
    if (requiredCapabilities.length > 64) throw new RangeError('too_many_required_capabilities');
    return withLock(() => {
      const events = readEvents(), state = expireAndProject(events), existing = state.tasks.get(taskId);
      if (existing) {
        if ((existing.goal !== undefined && existing.goal !== goal) || existing.inputSha256 !== inputSha256 || existing.priority !== priority || existing.maxAttempts !== maxAttempts || canonical(existing.requiredCapabilities) !== canonical(requiredCapabilities)) throw new Error('task_idempotency_conflict');
        return { ok: true, duplicate: true, task: publicTask(existing) };
      }
      const payloadRef = persistTaskPayload(taskId, goal, inputSha256);
      append(events, 'task_enqueued', { payload: { taskId, payloadRef, inputSha256, requiredCapabilities, priority, maxAttempts } }, { traceId, correlationId });
      return { ok: true, duplicate: false, task: publicTask(project(events).tasks.get(taskId)) };
    });
  }

  function claimTask(input) {
    const workerId = id(input && input.workerId, 'worker_id');
    const duration = integer(input.leaseMs === undefined ? leaseMs : input.leaseMs, 'lease_ms', 1000, 15 * 60 * 1000);
    return withLock(() => {
      const events = readEvents(), state = expireAndProject(events), worker = state.workers.get(workerId);
      if (!worker) throw new Error('worker_not_registered');
      if (worker.currentTaskId) return { ok: true, task: null, reason: 'worker_already_leased' };
      const available = [...state.tasks.values()].filter(task => task.status === 'queued' && task.requiredCapabilities.every(cap => worker.capabilities.includes(cap))).sort((a,b) => b.priority - a.priority || compareText(a.createdAt, b.createdAt) || compareText(a.taskId, b.taskId));
      if (!available.length) return { ok: true, task: null, reason: 'no_matching_task' };
      const task = available[0];
      const resolvedGoal = loadTaskPayload(task);
      const token = randomToken();
      if (typeof token !== 'string' || token.length < 32 || token.length > 256) throw new Error('lease_token_generator_invalid');
      const attempt = task.attempts + 1, fenceGeneration = task.fenceGeneration + 1, expiresAt = new Date(readNow() + duration).toISOString();
      append(events, 'lease_claimed', { payload: { taskId: task.taskId, workerId, attempt, fenceGeneration, tokenHash: digest(token), expiresAt } }, { traceId: task.traceId, correlationId: task.correlationId });
      return { ok: true, task: workerTask(project(events).tasks.get(task.taskId), resolvedGoal), leaseToken: token };
    });
  }

  function heartbeat(input) {
    const workerId = id(input && input.workerId, 'worker_id'), taskId = id(input.taskId, 'task_id');
    const duration = integer(input.leaseMs === undefined ? leaseMs : input.leaseMs, 'lease_ms', 1000, 15 * 60 * 1000);
    return withLock(() => {
      const events = readEvents(), state = expireAndProject(events), task = state.tasks.get(taskId);
      if (!verifyLease(task, workerId, input.leaseToken, input.fenceGeneration)) throw new Error('lease_invalid_or_expired');
      const expiresAt = new Date(readNow() + duration).toISOString();
      append(events, 'lease_heartbeat', { payload: { taskId, workerId, fenceGeneration: input.fenceGeneration, expiresAt } }, { traceId: task.traceId, correlationId: task.correlationId });
      return { ok: true, task: publicTask(project(events).tasks.get(taskId)) };
    });
  }

  function completeTask(input) {
    const workerId = id(input && input.workerId, 'worker_id'), taskId = id(input.taskId, 'task_id');
    const outputSha256 = hash(input.outputSha256, 'output_sha256');
    const evidenceRef = input.evidenceRef == null ? null : text(input.evidenceRef, 'evidence_ref', 512);
    return withLock(() => {
      const events = readEvents(), state = expireAndProject(events), task = state.tasks.get(taskId);
      if (!verifyLease(task, workerId, input.leaseToken, input.fenceGeneration)) throw new Error('lease_invalid_or_expired');
      append(events, 'task_completed', { payload: { taskId, workerId, fenceGeneration: input.fenceGeneration, outputSha256, evidenceRef } }, { traceId: task.traceId, correlationId: task.correlationId });
      return { ok: true, task: publicTask(project(events).tasks.get(taskId)) };
    });
  }

  function failTask(input) {
    const workerId = id(input && input.workerId, 'worker_id'), taskId = id(input.taskId, 'task_id');
    const reason = text(input.reason, 'failure_reason', 500);
    const retryable = input.retryable === true;
    return withLock(() => {
      const events = readEvents(), state = expireAndProject(events), task = state.tasks.get(taskId);
      if (!verifyLease(task, workerId, input.leaseToken, input.fenceGeneration)) throw new Error('lease_invalid_or_expired');
      const retry = retryable && task.attempts < task.maxAttempts;
      append(events, 'task_failed', { payload: { taskId, workerId, fenceGeneration: input.fenceGeneration, reason, retry } }, { traceId: task.traceId, correlationId: task.correlationId });
      return { ok: true, task: publicTask(project(events).tasks.get(taskId)) };
    });
  }

  function snapshot() {
    return withLock(() => {
      const events = readEvents(), state = project(events);
      const workers = [...state.workers.values()].map(safeWorker).sort((a,b) => a.workerId.localeCompare(b.workerId));
      const tasks = [...state.tasks.values()].map(publicTask).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
      return { schema: 'heavenzfire.worker-lease-snapshot.v1', eventCount: events.length, lastEventHash: events.length ? events[events.length - 1].eventHash : '0'.repeat(64), counts: { registeredWorkers: workers.length, activeWorkers: workers.filter(w => w.status === 'active').length, idleWorkers: workers.filter(w => w.status === 'idle').length, offlineWorkers: workers.filter(w => w.status === 'offline').length, queuedTasks: tasks.filter(t => t.status === 'queued').length, leasedTasks: tasks.filter(t => t.status === 'leased').length, expiredLeases: tasks.filter(t => t.leaseExpired).length, completedTasks: tasks.filter(t => t.status === 'completed').length, failedTasks: tasks.filter(t => t.status === 'failed').length }, workers, tasks };
    });
  }

  function verify() {
    // Verification is observational: it never expires leases, repairs tails,
    // appends events, or otherwise mutates the journal.
    return withLock(() => {
      let events;
      try {
        events = readEvents();
      } catch (error) {
        if (error && error.code === 'worker_event_incomplete_tail') {
          return {
            ok: false,
            error: error.code,
            completeEventCount: error.completeEventCount,
            incompleteTailBytes: error.incompleteTailBytes
          };
        }
        throw error;
      }
      const state = project(events);
      return { ok: true, eventCount: events.length, lastEventHash: events.length ? events[events.length - 1].eventHash : '0'.repeat(64), workerCount: state.workers.size, taskCount: state.tasks.size };
    });
  }

  return Object.freeze({ registerWorker, heartbeatWorker, enqueueTask, claimTask, heartbeat, completeTask, failTask, snapshot, verify, eventLogPath: target });
}

module.exports = { SCHEMA, createWorkerLeaseRegistry };
