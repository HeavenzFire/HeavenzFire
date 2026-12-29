'use strict';

const crypto = require('node:crypto');
const { createDotLifecycle } = require('./dot-lifecycle.cjs');
const fs = require('node:fs');
const path = require('node:path');

const GENESIS_HASH = '0'.repeat(64);
const MAX_RECORD_BYTES = 64 * 1024;
const TASK_TYPES = new Set(['research', 'review', 'maintenance', 'inference']);
const WORKER_ID = /^[A-Za-z0-9._-]{1,64}$/;

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonicalize(value[key]);
    return out;
  }
  return value;
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function safeJson(value, label) {
  let encoded;
  try { encoded = JSON.stringify(value); }
  catch { fail('invalid_json', label + ' must be JSON-serializable'); }
  if (typeof encoded !== 'string' || Buffer.byteLength(encoded, 'utf8') > MAX_RECORD_BYTES) {
    fail('record_too_large', label + ' exceeds the 64 KiB limit');
  }
  return JSON.parse(encoded);
}

function createDotsCore(options = {}) {
  const journalPath = options.journalPath;
  if (typeof journalPath !== 'string' || !journalPath.trim()) {
    fail('journal_path_required', 'A local journalPath is required');
  }
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const idFactory = typeof options.idFactory === 'function' ? options.idFactory : crypto.randomUUID;
  const leaseMs = Math.max(1000, Math.min(Number(options.leaseMs || 60000), 300000));
  const lifecycle = createDotLifecycle({ journalPath: options.lifecycleJournalPath || journalPath + '.lifecycle.wal.jsonl', now, leaseMs, maxAttempts: options.lifecycleMaxAttempts ?? 3, seed: options.lifecycleRetrySeed || 'heavenzfire-dots-core' });
  let ownerPublicKey = null;
  if (options.ownerPublicKeyPem) {
    try { ownerPublicKey = crypto.createPublicKey(options.ownerPublicKeyPem); }
    catch { fail('invalid_owner_public_key', 'Owner public key must be a valid PEM public key'); }
    if (ownerPublicKey.asymmetricKeyType !== 'ed25519') fail('invalid_owner_public_key', 'Owner key must use Ed25519');
  }
  const tasks = new Map();
  const idempotency = new Map();
  let sequence = 0;
  let previousHash = GENESIS_HASH;
  let closed = false;
  let paused = false;
  let lastOwnerControlIssuedAt = 0;

  fs.mkdirSync(path.dirname(path.resolve(journalPath)), { recursive: true });
  if (!fs.existsSync(journalPath)) fs.closeSync(fs.openSync(journalPath, 'wx', 0o600));

  function apply(record) {
    const p = record.payload;
    if (record.type === 'task.created') {
      tasks.set(p.task.id, { ...p.task, status: 'awaiting_approval', approved: false, workerId: null, leaseUntil: null, leaseGeneration: 0, retryCount: 0, nextAttemptAt: 0, result: null, error: null });
      idempotency.set(p.task.idempotencyKey, p.task.id);
    } else if (record.type === 'task.approved') {
      const task = tasks.get(p.id);
      if (!task || !p.approval) fail('journal_owner_signature_invalid', 'Approval event does not reference a known task');
      const expected = {
        domain: 'heavenzfire.dots.task-approval.v1', taskId: p.id, taskDigest: taskDigest(task),
        approvedBy: p.approval.approvedBy, reason: p.approval.reason,
        issuedAt: p.approval.issuedAt, expiresAt: p.approval.expiresAt
      };
      if (canonicalJson(expected) !== canonicalJson(Object.fromEntries(Object.entries(p.approval).filter(([key]) => key !== 'signature')))) fail('journal_owner_signature_invalid', 'Approval event payload does not match its task');
      verifyOwnerSignature(expected, p.approval.signature);
      task.approved = true; task.approval = p.approval; task.status = 'queued';
    } else if (record.type === 'control.run_state') {
      const control = p.control || {};
      const expected = { domain: 'heavenzfire.dots.owner-control.v1', action: control.action, reason: control.reason, issuedAt: control.issuedAt, expiresAt: control.expiresAt };
      if (!['pause', 'resume'].includes(control.action) || p.paused !== (control.action === 'pause') || control.issuedAt <= lastOwnerControlIssuedAt ||
          canonicalJson(expected) !== canonicalJson(Object.fromEntries(Object.entries(control).filter(([key]) => key !== 'signature')))) fail('journal_owner_signature_invalid', 'Owner control journal event is invalid or replayed');
      verifyOwnerSignature(expected, control.signature);
      paused = p.paused;
      lastOwnerControlIssuedAt = control.issuedAt;
    } else if (record.type === 'task.claimed') {
      const task = tasks.get(p.id);
      if (!task || task.status !== 'queued' || p.leaseGeneration !== task.leaseGeneration + 1 ||
          typeof p.workerId !== 'string' || !Number.isSafeInteger(p.leaseUntil) || p.leaseUntil <= 0) {
        fail('journal_lease_event_invalid', 'Lease claim event is inconsistent with task state');
      }
      task.status = 'leased'; task.workerId = p.workerId; task.leaseUntil = p.leaseUntil;
      task.leaseGeneration = p.leaseGeneration; task.nextAttemptAt = 0; task.error = null;
    } else if (record.type === 'task.heartbeat') {
      const task = tasks.get(p.id);
      if (!task || task.status !== 'leased' || task.workerId !== p.workerId ||
          task.leaseGeneration !== p.leaseGeneration || !Number.isSafeInteger(p.leaseUntil) ||
          p.leaseUntil <= task.leaseUntil) fail('journal_lease_event_invalid', 'Lease heartbeat event is invalid');
      task.leaseUntil = p.leaseUntil;
    } else if (record.type === 'task.released') {
      const task = tasks.get(p.id);
      if (!task || task.status !== 'leased' || task.workerId !== p.workerId ||
          task.leaseGeneration !== p.leaseGeneration || !Number.isSafeInteger(p.retryAt) ||
          p.retryAt < 0 || typeof p.reason !== 'string') fail('journal_lease_event_invalid', 'Lease release event is invalid');
      task.status = 'queued'; task.workerId = null; task.leaseUntil = null;
      task.nextAttemptAt = p.retryAt; task.error = p.reason;
    } else if (record.type === 'task.retry_queued') {
      const task = tasks.get(p.id);
      if (!task || task.status !== 'leased' || task.workerId !== p.workerId ||
          task.leaseGeneration !== p.leaseGeneration || task.retryCount >= (task.maxRetries ?? 2) ||
          !Number.isSafeInteger(p.retryAt) || p.retryAt < 0) fail('journal_retry_event_invalid', 'Retry event is invalid');
      task.retryCount += 1; task.status = 'queued'; task.workerId = null; task.leaseUntil = null;
      task.nextAttemptAt = p.retryAt; task.error = p.error;
    } else if (record.type === 'task.lease_expired') {
      const task = tasks.get(p.id);
      if (task && task.status === 'leased') {
        task.workerId = null; task.leaseUntil = null;
        if (task.retryCount < (task.maxRetries ?? 2)) {
          const retryAt = Number.isSafeInteger(p.retryAt) && p.retryAt >= 0 ? p.retryAt : 0;
          task.retryCount += 1; task.status = 'queued'; task.nextAttemptAt = retryAt; task.error = 'lease_expired';
        } else {
          task.status = 'failed'; task.error = 'lease_expired_max_retries_exceeded';
        }
      }
    } else if (record.type === 'task.completed') {
      const task = tasks.get(p.id);
      if (task) { task.status = 'completed'; task.result = p.result; task.workerId = null; task.leaseUntil = null; }
    } else if (record.type === 'task.failed') {
      const task = tasks.get(p.id);
      if (task) { task.status = 'failed'; task.error = p.error; task.workerId = null; task.leaseUntil = null; }
    } else if (record.type === 'task.cancelled') {
      const task = tasks.get(p.id);
      if (task) { task.status = 'cancelled'; task.workerId = null; task.leaseUntil = null; }
    } else {
      fail('unknown_event_type', 'Journal contains an unsupported event type');
    }
  }

  function validateAndReplay() {
    const content = fs.readFileSync(journalPath, 'utf8');
    if (!content) return;
    const lines = content.split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    for (const line of lines) {
      if (!line || Buffer.byteLength(line, 'utf8') > MAX_RECORD_BYTES) fail('journal_corrupt', 'Journal contains an empty or oversized record');
      let record;
      try { record = JSON.parse(line); } catch { fail('journal_corrupt', 'Journal contains malformed JSON; refusing recovery'); }
      const { hash, ...unsigned } = record || {};
      if (!Number.isSafeInteger(record?.sequence) || record.sequence !== sequence + 1 ||
          record.previousHash !== previousHash || typeof hash !== 'string' ||
          !/^[a-f0-9]{64}$/.test(hash) || sha256(canonicalJson(unsigned)) !== hash ||
          typeof record.type !== 'string' || !record.payload || typeof record.payload !== 'object') {
        fail('journal_integrity_failure', 'Journal sequence or hash-chain verification failed; refusing recovery');
      }
      apply(record);
      sequence = record.sequence;
      previousHash = hash;
    }
  }

  function append(type, payload) {
    if (closed) fail('core_closed', 'Dots Core is closed');
    const unsigned = { sequence: sequence + 1, at: new Date(now()).toISOString(), type, payload, previousHash };
    const record = { ...unsigned, hash: sha256(canonicalJson(unsigned)) };
    const line = JSON.stringify(record) + '\n';
    const fd = fs.openSync(journalPath, 'a', 0o600);
    try {
      fs.writeSync(fd, line);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    apply(record);
    sequence = record.sequence;
    previousHash = record.hash;
    return record;
  }

  validateAndReplay();

  function getTask(id) {
    const task = tasks.get(id);
    if (!task) fail('task_not_found', 'Task does not exist');
    return task;
  }

  function publicTask(task) {
    return JSON.parse(JSON.stringify(task));
  }

  function createTask(input = {}) {
    if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 200) fail('invalid_title', 'Task title must be 1–200 characters');
    if (!TASK_TYPES.has(input.type)) fail('invalid_task_type', 'Task type must be research, review, maintenance, or inference');
    const idempotencyKey = typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim() ? input.idempotencyKey.trim() : idFactory();
    if (idempotencyKey.length > 128) fail('invalid_idempotency_key', 'Idempotency key is too long');
    const existingId = idempotency.get(idempotencyKey);
    if (existingId) return publicTask(getTask(existingId));
    const runAt = input.runAt === undefined ? now() : Number(input.runAt);
    if (!Number.isSafeInteger(runAt) || runAt < 0) fail('invalid_run_at', 'runAt must be a non-negative Unix timestamp in milliseconds');
    const maxRetries = input.maxRetries === undefined ? 2 : Number(input.maxRetries);
    if (!Number.isSafeInteger(maxRetries) || maxRetries < 0 || maxRetries > 5) fail('invalid_max_retries', 'maxRetries must be an integer from 0 to 5');
    const task = {
      id: String(idFactory()),
      idempotencyKey,
      title: input.title.trim(),
      type: input.type,
      input: safeJson(input.input === undefined ? {} : input.input, 'task input'),
      createdAt: now(),
      runAt,
      maxRetries
    };
    append('task.created', { task });
    return publicTask(getTask(task.id));
  }

  function taskDigest(task) {
    const subject = { id: task.id, title: task.title, type: task.type, input: task.input, createdAt: task.createdAt, runAt: task.runAt };
    if (Object.prototype.hasOwnProperty.call(task, 'maxRetries')) subject.maxRetries = task.maxRetries;
    return sha256(canonicalJson(subject));
  }

  function approvalPayload(id, approval = {}) {
    const task = getTask(id);
    return {
      domain: 'heavenzfire.dots.task-approval.v1',
      taskId: id,
      taskDigest: taskDigest(task),
      approvedBy: String(approval.approvedBy || ''),
      reason: String(approval.reason || ''),
      issuedAt: Number(approval.issuedAt),
      expiresAt: Number(approval.expiresAt)
    };
  }

  function controlPayload(control = {}) {
    return {
      domain: 'heavenzfire.dots.owner-control.v1',
      action: String(control.action || ''),
      reason: String(control.reason || ''),
      issuedAt: Number(control.issuedAt),
      expiresAt: Number(control.expiresAt)
    };
  }

  function verifyOwnerSignature(payload, signature) {
    if (!ownerPublicKey) fail('owner_key_not_configured', 'Ed25519 owner public key is required for approvals and controls');
    if (typeof signature !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(signature)) fail('invalid_owner_signature', 'A base64 Ed25519 signature is required');
    let valid = false;
    try { valid = crypto.verify(null, Buffer.from(canonicalJson(payload)), ownerPublicKey, Buffer.from(signature, 'base64')); }
    catch { valid = false; }
    if (!valid) fail('invalid_owner_signature', 'Owner signature verification failed');
  }

  function validateOwnerWindow(payload) {
    const timestamp = now();
    if (!Number.isSafeInteger(payload.issuedAt) || !Number.isSafeInteger(payload.expiresAt) ||
        payload.issuedAt > timestamp + 30000 || payload.issuedAt < timestamp - 300000 ||
        payload.expiresAt <= timestamp || payload.expiresAt - payload.issuedAt > 900000) {
      fail('owner_signature_expired', 'Owner authorization must be current and expire within 15 minutes');
    }
  }

  function approveTask(id, approval = {}) {
    const task = getTask(id);
    if (task.status !== 'awaiting_approval') fail('invalid_task_state', 'Only tasks awaiting approval can be approved');
    if (typeof approval.approvedBy !== 'string' || !approval.approvedBy.trim() || approval.approvedBy.length > 100) {
      fail('approval_identity_required', 'Approval must identify the approving operator');
    }
    if (typeof approval.reason !== 'string' || !approval.reason.trim() || approval.reason.length > 500) {
      fail('approval_reason_required', 'Approval must include a concise reason');
    }
    const payload = approvalPayload(id, approval);
    validateOwnerWindow(payload);
    verifyOwnerSignature(payload, approval.signature);
    append('task.approved', { id, approval: { ...payload, signature: approval.signature } });
    return publicTask(getTask(id));
  }

  function setRunState(control = {}) {
    if (!['pause', 'resume'].includes(control.action)) fail('invalid_owner_action', 'Owner action must be pause or resume');
    if (typeof control.reason !== 'string' || !control.reason.trim() || control.reason.length > 500) fail('owner_reason_required', 'Owner control requires a reason');
    const payload = controlPayload(control);
    validateOwnerWindow(payload);
    if (payload.issuedAt <= lastOwnerControlIssuedAt) fail('owner_control_replay', 'Owner control timestamp must be newer than the last accepted control');
    verifyOwnerSignature(payload, control.signature);
    append('control.run_state', {
      paused: control.action === 'pause',
      control: { ...payload, signature: control.signature }
    });
    return { paused, control: { ...payload, signature: control.signature }, sequence };
  }

  function claimNext(workerId, allowedTypes = [...TASK_TYPES]) {
    if (typeof workerId !== 'string' || !WORKER_ID.test(workerId)) fail('invalid_worker_id', 'Worker ID is invalid');
    if (!Array.isArray(allowedTypes) || !allowedTypes.length || allowedTypes.some(type => !TASK_TYPES.has(type))) fail('invalid_task_capability', 'Worker task capabilities must be a non-empty list of supported task types');
    const timestamp = now();
    for (const task of tasks.values()) {
      if (task.status === 'leased' && task.leaseUntil <= timestamp) {
        const retryAt = task.retryCount < (task.maxRetries ?? 2) ? timestamp + Math.min(300000, 1000 * (2 ** task.retryCount)) : null;
        append('task.lease_expired', { id: task.id, retryAt });
      }
    }
    if (paused) return null;
    const task = [...tasks.values()].find(item => item.status === 'queued' && item.approved && item.runAt <= timestamp && (item.nextAttemptAt || 0) <= timestamp && allowedTypes.includes(item.type));
    if (!task) return null;
    append('task.claimed', { id: task.id, workerId, leaseUntil: timestamp + leaseMs, leaseGeneration: task.leaseGeneration + 1 });
    return publicTask(getTask(task.id));
  }

  function completeTask(id, workerId, leaseGeneration, result) {
    const task = getTask(id);
    if (task.status !== 'leased' || task.workerId !== workerId || task.leaseGeneration !== leaseGeneration || task.leaseUntil <= now()) fail('lease_not_owned', 'Worker does not hold the current fenced lease for this task');
    append('task.completed', { id, result: safeJson(result, 'task result') });
    return publicTask(getTask(id));
  }

  function heartbeatTask(id, workerId, leaseGeneration, durationMs = leaseMs) {
    const task = getTask(id);
    if (task.status !== 'leased' || task.workerId !== workerId || task.leaseGeneration !== leaseGeneration || task.leaseUntil <= now()) fail('lease_not_owned', 'Worker does not hold the current fenced lease');
    const duration = Number(durationMs);
    if (!Number.isSafeInteger(duration) || duration < 1000 || duration > 300000) fail('invalid_lease_duration', 'Lease duration must be 1000..300000 ms');
    const leaseUntil = now() + duration;
    if (leaseUntil <= task.leaseUntil) fail('lease_not_extended', 'Heartbeat must extend the current lease');
    append('task.heartbeat', { id, workerId, leaseGeneration, leaseUntil });
    return publicTask(getTask(id));
  }

  function releaseTask(id, workerId, leaseGeneration, reason, delayMs = 1000) {
    const task = getTask(id);
    if (task.status !== 'leased' || task.workerId !== workerId || task.leaseGeneration !== leaseGeneration || task.leaseUntil <= now()) fail('lease_not_owned', 'Worker does not hold the current fenced lease');
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 500) fail('release_reason_required', 'Lease release requires a reason');
    const delay = Number(delayMs);
    if (!Number.isSafeInteger(delay) || delay < 0 || delay > 300000) fail('invalid_release_delay', 'Release delay must be 0..300000 ms');
    append('task.released', { id, workerId, leaseGeneration, reason: reason.trim(), retryAt: now() + delay });
    return publicTask(getTask(id));
  }

  function failTask(id, workerId, leaseGeneration, error, options = {}) {
    const task = getTask(id);
    if (task.status !== 'leased' || task.workerId !== workerId || task.leaseGeneration !== leaseGeneration || task.leaseUntil <= now()) fail('lease_not_owned', 'Worker does not hold the current fenced lease for this task');
    const message = typeof error === 'string' ? error.trim().slice(0, 500) : 'worker_failed';
    if (options.retryable === true && task.retryCount < (task.maxRetries ?? 2)) {
      const delay = Number.isSafeInteger(options.retryDelayMs) ? Math.max(0, Math.min(options.retryDelayMs, 300000)) : Math.min(300000, 1000 * (2 ** task.retryCount));
      append('task.retry_queued', { id, workerId, leaseGeneration, error: message || 'worker_failed', retryAt: now() + delay });
    } else {
      append('task.failed', { id, error: message || 'worker_failed' });
    }
    return publicTask(getTask(id));
  }

  function cancelTask(id) {
    const task = getTask(id);
    if (task.status === 'leased') fail('task_running', 'A leased task cannot be cancelled until cooperative worker cancellation is implemented');
    if (['completed', 'failed', 'cancelled'].includes(task.status)) fail('invalid_task_state', 'Terminal tasks cannot be cancelled');
    append('task.cancelled', { id });
    return publicTask(getTask(id));
  }

  function listTasks() {
    return [...tasks.values()].map(publicTask);
  }

  function status() {
    const counts = {};
    for (const task of tasks.values()) counts[task.status] = (counts[task.status] || 0) + 1;
    return { schemaVersion: 1, sequence, headHash: previousHash, taskCount: tasks.size, paused, lastOwnerControlIssuedAt, counts };
  }

  function close() { closed = true; lifecycle.close(); }

  return Object.freeze({ createTask, approveTask, approvalPayload, taskDigest: id => taskDigest(getTask(id)), controlPayload, setRunState, claimNext, heartbeatTask, releaseTask, completeTask, failTask, cancelTask, listTasks, status, lifecycle, close });
}

module.exports = { createDotsCore, canonicalJson };
