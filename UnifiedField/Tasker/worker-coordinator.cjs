'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { createTaskLedger } = require('../LocalOrchestrator/task-ledger.cjs');

const MAX_WORKERS = 64;
const MAX_TASKS = 1000;
const MAX_PAYLOAD_BYTES = 16 * 1024;
const MAX_RESULT_BYTES = 64 * 1024;
const MIN_LEASE_MS = 5_000;
const MAX_LEASE_MS = 5 * 60_000;
const MAX_HEARTBEAT_AGE_MS = 60_000;

function clone(value) { return JSON.parse(JSON.stringify(value)); }
function object(value, field, maxBytes) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(field + '_must_be_object');
  const encoded = JSON.stringify(value);
  if (Buffer.byteLength(encoded, 'utf8') > maxBytes) throw new RangeError(field + '_too_large');
  const copy = JSON.parse(encoded);
  const scan = (item, key = field) => {
    if (typeof item === 'string' && /Bearer\s+\S+|gh[pousr]_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{12,}/i.test(item)) throw new Error(key + '_contains_secret_material');
    if (item && typeof item === 'object') for (const [name, child] of Object.entries(item)) {
      if (/(authorization|secret|password|credential|api[_-]?key|access[_-]?token|refresh[_-]?token)/i.test(name)) throw new Error(key + '_contains_secret_field');
      scan(child, key + '.' + name);
    }
  };
  scan(copy);
  return copy;
}
function hashToken(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
function equalHash(left, right) {
  const a = Buffer.from(String(left || ''), 'hex'); const b = Buffer.from(String(right || ''), 'hex');
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

function createWorkerCoordinator(options = {}) {
  const now = options.now || (() => Date.now());
  const allowedTypes = new Set(options.taskTypes || []);
  for (const type of allowedTypes) if (typeof type !== 'string' || !/^[a-z][a-z0-9.-]{1,63}$/.test(type)) throw new TypeError('invalid_worker_task_type');
  const root = options.ledgerPath || path.join(__dirname, 'data', 'workers');
  const workersLedger = options.workersLedger || createTaskLedger({ filePath: root + '.workers.jsonl' });
  const tasksLedger = options.tasksLedger || createTaskLedger({ filePath: root + '.tasks.jsonl' });
  const leasesLedger = options.leasesLedger || createTaskLedger({ filePath: root + '.leases.jsonl' });
  const auditLedger = options.auditLedger || createTaskLedger({ filePath: root + '.audit.jsonl' });
  const workers = new Map(workersLedger.load().map(item => [item.id, item]));
  const tasks = new Map(tasksLedger.load().map(item => [item.id, item]));
  const leases = new Map(leasesLedger.load().map(item => [item.id, item]));

  function audit(type, details = {}) {
    const event = { id: crypto.randomUUID(), type, at: new Date(now()).toISOString(), ...details };
    auditLedger.save(event);
  }
  function saveWorker(worker) { worker.updatedAt = new Date(now()).toISOString(); workersLedger.save(worker); workers.set(worker.id, worker); }
  function saveTask(task) { task.updatedAt = new Date(now()).toISOString(); tasksLedger.save(task); tasks.set(task.id, task); }
  function saveLease(lease) { leasesLedger.save(lease); leases.set(lease.id, lease); }
  function publicWorker(worker) {
    const { tokenHash, ...safe } = worker;
    safe.status = now() - Date.parse(safe.lastHeartbeatAt) > MAX_HEARTBEAT_AGE_MS ? 'stale' : 'online';
    return clone(safe);
  }
  function authenticate(workerId, token) {
    const worker = workers.get(workerId);
    if (!worker || !equalHash(worker.tokenHash, hashToken(token))) throw new Error('worker_unauthorized');
    return worker;
  }
  function expireLeases() {
    const at = now();
    for (const lease of leases.values()) {
      if (lease.state !== 'active' || lease.expiresAtMs > at) continue;
      lease.state = 'expired'; lease.closedAt = new Date(at).toISOString(); saveLease(lease);
      const task = tasks.get(lease.taskId);
      if (task && task.state === 'leased' && task.leaseId === lease.id) {
        task.leaseId = null;
        task.state = task.attempts >= task.maxAttempts ? 'failed' : 'pending';
        task.lastError = 'lease_expired';
        saveTask(task);
      }
      const worker = workers.get(lease.workerId);
      if (worker) { worker.activeLeaseId = null; saveWorker(worker); }
      audit('worker_lease_expired', { leaseId: lease.id, taskId: lease.taskId, workerId: lease.workerId });
    }
  }
  function register(input) {
    if (workers.size >= MAX_WORKERS) throw new RangeError('worker_limit_reached');
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 80) throw new TypeError('worker_name_must_be_1_to_80_characters');
    if (!Array.isArray(input.capabilities) || input.capabilities.length < 1 || input.capabilities.length > 32) throw new TypeError('worker_capabilities_required');
    const capabilities = [...new Set(input.capabilities)];
    if (capabilities.some(type => !allowedTypes.has(type))) throw new Error('worker_capability_not_allowlisted');
    const token = crypto.randomBytes(32).toString('base64url');
    const timestamp = new Date(now()).toISOString();
    const worker = { id: crypto.randomUUID(), name, capabilities, tokenHash: hashToken(token), status: 'online', registeredAt: timestamp, lastHeartbeatAt: timestamp, updatedAt: timestamp, activeLeaseId: null };
    saveWorker(worker); audit('worker_registered', { workerId: worker.id, capabilities });
    return { worker: publicWorker(worker), token };
  }
  function heartbeat(workerId, token, input = {}) {
    const worker = authenticate(workerId, token);
    if (input.capabilities !== undefined) {
      if (!Array.isArray(input.capabilities) || input.capabilities.some(type => !allowedTypes.has(type))) throw new Error('worker_capability_not_allowlisted');
      worker.capabilities = [...new Set(input.capabilities)];
    }
    worker.status = 'online'; worker.lastHeartbeatAt = new Date(now()).toISOString(); saveWorker(worker);
    audit('worker_heartbeat', { workerId });
    return publicWorker(worker);
  }
  function enqueue(input) {
    expireLeases();
    if (tasks.size >= MAX_TASKS) throw new RangeError('worker_task_limit_reached');
    if (!allowedTypes.has(input.type)) throw new Error('worker_task_type_not_allowlisted');
    const payload = object(input.payload || {}, 'task_payload', MAX_PAYLOAD_BYTES);
    const maxAttempts = input.maxAttempts === undefined ? 3 : Number(input.maxAttempts);
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) throw new RangeError('maxAttempts_must_be_1_to_5');
    const timestamp = new Date(now()).toISOString();
    const task = { id: crypto.randomUUID(), type: input.type, payload, state: 'pending', attempts: 0, maxAttempts, idempotencyKey: crypto.randomUUID(), leaseId: null, createdAt: timestamp, updatedAt: timestamp, lastError: null, result: null };
    saveTask(task); audit('worker_task_enqueued', { taskId: task.id, type: task.type });
    return clone(task);
  }
  function claim(workerId, token, input = {}) {
    const worker = authenticate(workerId, token);
    expireLeases();
    if (now() - Date.parse(worker.lastHeartbeatAt) > MAX_HEARTBEAT_AGE_MS) throw new Error('worker_heartbeat_stale');
    if (worker.activeLeaseId) throw new Error('worker_already_has_active_lease');
    const leaseMs = input.leaseMs === undefined ? 30_000 : Number(input.leaseMs);
    if (!Number.isSafeInteger(leaseMs) || leaseMs < MIN_LEASE_MS || leaseMs > MAX_LEASE_MS) throw new RangeError('leaseMs_must_be_5000_to_300000');
    const task = [...tasks.values()].filter(item => item.state === 'pending' && worker.capabilities.includes(item.type)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
    if (!task) return null;
    const at = now();
    const lease = { id: crypto.randomUUID(), taskId: task.id, workerId, state: 'active', issuedAt: new Date(at).toISOString(), expiresAtMs: at + leaseMs, attempt: task.attempts + 1 };
    task.state = 'leased'; task.leaseId = lease.id; task.attempts += 1; task.lastError = null;
    worker.activeLeaseId = lease.id;
    saveLease(lease); saveTask(task); saveWorker(worker);
    audit('worker_lease_issued', { leaseId: lease.id, taskId: task.id, workerId, attempt: task.attempts });
    return { lease: clone(lease), task: clone(task) };
  }
  function receipt(workerId, token, input) {
    const worker = authenticate(workerId, token);
    expireLeases();
    const lease = leases.get(input.leaseId);
    if (!lease || lease.workerId !== workerId || lease.state !== 'active' || lease.expiresAtMs <= now() || worker.activeLeaseId !== lease.id) throw new Error('lease_not_active_for_worker');
    if (!['succeeded', 'failed'].includes(input.status)) throw new TypeError('receipt_status_invalid');
    const task = tasks.get(lease.taskId);
    if (!task || task.leaseId !== lease.id || task.state !== 'leased') throw new Error('lease_task_state_mismatch');
    const at = now();
    lease.state = input.status === 'succeeded' ? 'completed' : 'failed'; lease.closedAt = new Date(at).toISOString();
    task.leaseId = null;
    if (input.status === 'succeeded') { task.state = 'completed'; task.result = object(input.result || {}, 'task_result', MAX_RESULT_BYTES); task.lastError = null; }
    else { task.state = task.attempts >= task.maxAttempts ? 'failed' : 'pending'; task.lastError = String(input.error || 'worker_task_failed').replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]').replace(/\b(api[_-]?key|access[_-]?token|refresh[_-]?token|token|password|secret)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]').replace(/\s+/g, ' ').slice(0, 200); }
    worker.activeLeaseId = null;
    saveLease(lease); saveTask(task); saveWorker(worker);
    audit('worker_receipt_accepted', { leaseId: lease.id, taskId: task.id, workerId, status: input.status });
    return clone(task);
  }
  function listWorkers() { return [...workers.values()].map(publicWorker); }
  function listTasks() { expireLeases(); return [...tasks.values()].map(clone); }
  function listAudit(limit = 100) {
    const count = Math.max(1, Math.min(500, Number(limit) || 100));
    return auditLedger.load().slice(-count);
  }
  expireLeases();
  return Object.freeze({ register, heartbeat, enqueue, claim, receipt, listWorkers, listTasks, listAudit, allowedTypes: [...allowedTypes] });
}

module.exports = { createWorkerCoordinator, MIN_LEASE_MS, MAX_LEASE_MS };
