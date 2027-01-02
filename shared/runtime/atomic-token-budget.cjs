
'use strict';

// Single-host, multi-process atomic token-budget ledger.
// Coordination is limited to processes sharing a local filesystem with atomic
// exclusive-create and rename semantics. This is not a distributed database.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const HASH = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_LEDGER_BYTES = 16 * 1024 * 1024;

function integer(value, name, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(name + '_out_of_range');
  return value;
}
function validId(value, name) {
  if (typeof value !== 'string' || !ID.test(value)) throw new TypeError(name + '_invalid');
  return value;
}
function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
function sha(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function atomicWrite(file, data) {
  const temp = file + '.' + process.pid + '.' + crypto.randomUUID() + '.tmp';
  const fd = fs.openSync(temp, 'wx', 0o600);
  try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  fs.renameSync(temp, file);
  try { const dir = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); } } catch {}
}
function alive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (e) { return e && e.code === 'EPERM'; }
}

function createAtomicTokenBudget({ ledgerPath, maxInputTokens, maxOutputTokens, maxTotalTokens, lockTimeoutMs = 5000, now = Date.now } = {}) {
  if (typeof ledgerPath !== 'string' || !ledgerPath) throw new TypeError('ledger_path_required');
  integer(maxInputTokens, 'max_input_tokens', 1);
  integer(maxOutputTokens, 'max_output_tokens', 1);
  integer(maxTotalTokens, 'max_total_tokens', 1);
  integer(lockTimeoutMs, 'lock_timeout_ms', 1, 60000);
  if (typeof now !== 'function') throw new TypeError('clock_invalid');
  const file = path.resolve(ledgerPath), lock = file + '.lock';
  fs.mkdirSync(path.dirname(file), { recursive: true });

  function withLock(fn) {
    const started = now();
    let fd, lockId;
    while (fd === undefined) {
      lockId = crypto.randomUUID();
      try {
        fd = fs.openSync(lock, 'wx', 0o600);
        fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, lockId, createdAt: now() }));
        fs.fsyncSync(fd);
      } catch (e) {
        if (fd !== undefined) { try { fs.closeSync(fd); } catch {} fd = undefined; }
        const contention = e && ['EEXIST', 'EPERM', 'EACCES'].includes(e.code);
        if (!contention) throw e;
        if (!fs.existsSync(lock)) continue;
        try {
          const stat = fs.lstatSync(lock);
          if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 4096) {
            throw new Error('budget_lock_invalid');
          }
          const owner = JSON.parse(fs.readFileSync(lock, 'utf8'));
          if (!owner || !Number.isSafeInteger(owner.pid) || owner.pid < 1 ||
              !Number.isFinite(owner.createdAt) || typeof owner.lockId !== 'string' || !owner.lockId) {
            throw new Error('budget_lock_invalid');
          }
          if (now() - owner.createdAt > 30000 && !alive(owner.pid)) fs.unlinkSync(lock);
        } catch (readError) {
          if (readError && readError.code === 'ENOENT') continue;
          // Malformed or unsafe locks are never stolen automatically.
        }
        if (now() - started >= lockTimeoutMs) throw new Error('budget_lock_timeout');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
      }
    }
    try { return fn(); }
    finally {
      try { fs.closeSync(fd); } catch {}
      try {
        const owner = JSON.parse(fs.readFileSync(lock, 'utf8'));
        if (owner.lockId === lockId) fs.unlinkSync(lock);
      } catch {}
    }
  }

  function read() {
    if (!fs.existsSync(file)) return { schema: 'heavenzfire.token-budget.v1', sequence: 0, previousHash: '0'.repeat(64), events: [] };
    const raw = fs.readFileSync(file, 'utf8');
    if (Buffer.byteLength(raw) > MAX_LEDGER_BYTES) throw new Error('budget_ledger_too_large');
    let state;
    try { state = JSON.parse(raw); } catch { throw new Error('budget_ledger_corrupt'); }
    if (!state || state.schema !== 'heavenzfire.token-budget.v1' || !Array.isArray(state.events)) throw new Error('budget_ledger_schema_invalid');
    let previous = '0'.repeat(64);
    state.events.forEach((event, index) => {
      const unsigned = { ...event }; delete unsigned.hash;
      if (event.sequence !== index + 1 || event.previousHash !== previous || !HASH.test(event.hash || '') || sha(canonical(unsigned)) !== event.hash) {
        throw new Error('budget_ledger_chain_invalid_at_' + (index + 1));
      }
      previous = event.hash;
    });
    if (state.sequence !== state.events.length || state.previousHash !== previous) throw new Error('budget_ledger_head_invalid');
    return state;
  }

  function append(state, type, payload) {
    const unsigned = { sequence: state.sequence + 1, type, at: new Date(now()).toISOString(), previousHash: state.previousHash, ...payload };
    const event = { ...unsigned, hash: sha(canonical(unsigned)) };
    state.events.push(event); state.sequence = event.sequence; state.previousHash = event.hash;
    atomicWrite(file, JSON.stringify(state) + '\n');
    return event;
  }

  function totals(state) {
    const reservations = new Map(), taskUsage = new Map(), taskReserved = new Map(), taskCeilings = new Map();
    let inputTokens = 0, outputTokens = 0;
    for (const event of state.events) {
      if (event.type === 'reserve') {
        reservations.set(event.reservationId, { ...event, status: 'reserved' });
        const ceiling = taskCeilings.get(event.taskId);
        const proposed = { input: event.taskInputTokenCeiling, output: event.taskOutputTokenCeiling };
        if (ceiling && (ceiling.input !== proposed.input || ceiling.output !== proposed.output)) throw new Error('budget_task_ceiling_conflict');
        taskCeilings.set(event.taskId, proposed);
      }
      if (event.type === 'settle') {
        const r = reservations.get(event.reservationId);
        if (r) {
          r.status = 'settled';
          inputTokens += event.inputTokens; outputTokens += event.outputTokens;
          const used = taskUsage.get(r.taskId) || { input: 0, output: 0 };
          used.input += event.inputTokens; used.output += event.outputTokens; taskUsage.set(r.taskId, used);
        }
      }
      if (event.type === 'release') {
        const r = reservations.get(event.reservationId);
        if (r) r.status = 'released';
      }
    }
    let reservedInput = 0, reservedOutput = 0;
    for (const r of reservations.values()) if (r.status === 'reserved') {
      reservedInput += r.inputTokens; reservedOutput += r.outputTokens;
      const pending = taskReserved.get(r.taskId) || { input: 0, output: 0 };
      pending.input += r.inputTokens; pending.output += r.outputTokens; taskReserved.set(r.taskId, pending);
    }
    return { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens, reservedInput, reservedOutput, reservations, taskUsage, taskReserved, taskCeilings };
  }

  function reserve({ reservationId, taskId, attempt, inputTokenCeiling, outputTokenCeiling, taskInputTokenCeiling = maxInputTokens, taskOutputTokenCeiling = maxOutputTokens } = {}) {
    validId(reservationId, 'reservation_id'); validId(taskId, 'task_id');
    integer(attempt, 'attempt', 1); integer(inputTokenCeiling, 'input_token_ceiling', 1);
    integer(outputTokenCeiling, 'output_token_ceiling', 1);
    integer(taskInputTokenCeiling, 'task_input_token_ceiling', 1);
    integer(taskOutputTokenCeiling, 'task_output_token_ceiling', 1);
    if (inputTokenCeiling > taskInputTokenCeiling || outputTokenCeiling > taskOutputTokenCeiling) throw new RangeError('attempt_ceiling_exceeds_task_ceiling');
    return withLock(() => {
      const state = read(), t = totals(state);
      const existing = t.reservations.get(reservationId);
      if (existing) {
        if (existing.taskId !== taskId || existing.attempt !== attempt || existing.inputTokens !== inputTokenCeiling || existing.outputTokens !== outputTokenCeiling || existing.taskInputTokenCeiling !== taskInputTokenCeiling || existing.taskOutputTokenCeiling !== taskOutputTokenCeiling) throw new Error('budget_reservation_idempotency_conflict');
        return { duplicate: true, status: existing.status, snapshot: snapshotFrom(t) };
      }
      const taskUsed = t.taskUsage.get(taskId) || { input: 0, output: 0 };
      const taskPending = t.taskReserved.get(taskId) || { input: 0, output: 0 };
      const taskCeiling = t.taskCeilings.get(taskId);
      if (taskCeiling && (taskCeiling.input !== taskInputTokenCeiling || taskCeiling.output !== taskOutputTokenCeiling)) throw new Error('budget_task_ceiling_conflict');
      if (taskUsed.input + taskPending.input + inputTokenCeiling > taskInputTokenCeiling || taskUsed.output + taskPending.output + outputTokenCeiling > taskOutputTokenCeiling) {
        return { granted: false, reason: 'task_token_ceiling_exhausted', snapshot: snapshotFrom(t) };
      }
      if (t.inputTokens + t.reservedInput + inputTokenCeiling > maxInputTokens ||
          t.outputTokens + t.reservedOutput + outputTokenCeiling > maxOutputTokens ||
          t.totalTokens + t.reservedInput + t.reservedOutput + inputTokenCeiling + outputTokenCeiling > maxTotalTokens) {
        return { granted: false, reason: 'token_budget_exhausted', snapshot: snapshotFrom(t) };
      }
      append(state, 'reserve', { reservationId, taskId, attempt, inputTokens: inputTokenCeiling, outputTokens: outputTokenCeiling, taskInputTokenCeiling, taskOutputTokenCeiling });
      return { granted: true, duplicate: false, snapshot: snapshotFrom(totals(state)) };
    });
  }

  function settle({ reservationId, inputTokens, outputTokens } = {}) {
    validId(reservationId, 'reservation_id'); integer(inputTokens, 'input_tokens'); integer(outputTokens, 'output_tokens');
    return withLock(() => {
      const state = read(), t = totals(state), r = t.reservations.get(reservationId);
      if (!r || r.status !== 'reserved') throw new Error('budget_reservation_not_active');
      if (inputTokens > r.inputTokens || outputTokens > r.outputTokens) throw new Error('token_ceiling_exceeded');
      append(state, 'settle', { reservationId, inputTokens, outputTokens });
      return snapshotFrom(totals(read()));
    });
  }

  function release({ reservationId } = {}) {
    validId(reservationId, 'reservation_id');
    return withLock(() => {
      const state = read(), t = totals(state), r = t.reservations.get(reservationId);
      if (!r || r.status !== 'reserved') return { released: false, snapshot: snapshotFrom(t) };
      append(state, 'release', { reservationId });
      return { released: true, snapshot: snapshotFrom(totals(read())) };
    });
  }

  function snapshot() { return withLock(() => snapshotFrom(totals(read()))); }
  function snapshotFrom(t) {
    return { inputTokens: t.inputTokens, outputTokens: t.outputTokens, consumedTokens: t.totalTokens,
      reservedInputTokens: t.reservedInput, reservedOutputTokens: t.reservedOutput,
      remainingInputTokens: maxInputTokens - t.inputTokens - t.reservedInput,
      remainingOutputTokens: maxOutputTokens - t.outputTokens - t.reservedOutput,
      remainingTotalTokens: maxTotalTokens - t.totalTokens - t.reservedInput - t.reservedOutput,
      ceilings: { inputTokens: maxInputTokens, outputTokens: maxOutputTokens, totalTokens: maxTotalTokens } };
  }
  function verify() { return withLock(() => { const s = read(); return { ok: true, events: s.sequence, headHash: s.previousHash }; }); }
  return Object.freeze({ reserve, settle, release, snapshot, verify });
}

module.exports = { createAtomicTokenBudget };
