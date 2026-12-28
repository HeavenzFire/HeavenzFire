'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_RECORD_BYTES = 1024 * 1024;
const HASH_RE = /^[a-f0-9]{64}$/;
const ZERO_HASH = '0'.repeat(64);

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function processIsAlive(pid) {
  if (!Number.isInteger(pid) || pid < 1) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error && error.code === 'EPERM'; }
}

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function createTaskLedger({ filePath, lockTimeoutMs = 5000, staleLockMs = 30000 } = {}) {
  if (!filePath || typeof filePath !== 'string') throw new Error('ledger_file_path_required');
  const target = path.resolve(filePath);
  const directory = path.dirname(target);
  const lockPath = target + '.lock';
  const payloadDir = target + '.payloads';
  fs.mkdirSync(directory, { recursive: true });

  function withLock(operation) {
    const started = Date.now();
    let lockFd;
    let token;
    while (lockFd === undefined) {
      token = crypto.randomUUID();
      try {
        lockFd = fs.openSync(lockPath, 'wx', 0o600);
        fs.writeFileSync(lockFd, JSON.stringify({ pid: process.pid, token, createdAt: Date.now() }));
        fs.fsyncSync(lockFd);
      } catch (error) {
        if (lockFd !== undefined) {
          try { fs.closeSync(lockFd); } catch {}
          lockFd = undefined;
        }
        if (!error || error.code !== 'EEXIST') throw error;
        try {
          const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
          const age = Date.now() - Number(lock.createdAt || 0);
          if (age > staleLockMs && !processIsAlive(Number(lock.pid))) fs.unlinkSync(lockPath);
        } catch (readError) {
          if (readError && readError.code === 'ENOENT') continue;
          // Malformed lock metadata has no verifiable owner. Never steal it by age.
        }
        if (Date.now() - started >= lockTimeoutMs) throw new Error('ledger_lock_timeout');
        sleepSync(10);
      }
    }
    try { return operation(); }
    finally {
      try { fs.closeSync(lockFd); } catch {}
      try {
        const current = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        if (current.token === token) fs.unlinkSync(lockPath);
      } catch {}
    }
  }

  function persistTask(task) {
    const serialized = JSON.stringify(task);
    const bytes = Buffer.from(serialized, 'utf8');
    if (bytes.length > MAX_RECORD_BYTES) throw new Error('ledger_task_payload_too_large');
    const payloadSha256 = sha256(bytes);
    const payloadRef = sha256(task.id + '\0' + payloadSha256);
    fs.mkdirSync(payloadDir, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(payloadDir, 0o700); } catch {}
    const dirStat = fs.lstatSync(payloadDir);
    if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) throw new Error('ledger_payload_directory_unsafe');
    const file = path.join(payloadDir, payloadRef + '.json');
    try {
      const fd = fs.openSync(file, 'wx', 0o600);
      try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      try { fs.chmodSync(file, 0o600); } catch {}
    } catch (error) {
      if (!error || error.code !== 'EEXIST') throw error;
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > MAX_RECORD_BYTES) {
        throw new Error('ledger_payload_file_unsafe');
      }
      const existing = fs.readFileSync(file);
      if (sha256(existing) !== payloadSha256 || !existing.equals(bytes)) throw new Error('ledger_payload_collision');
    }
    return { payloadRef, payloadSha256 };
  }

  function readPayload(record) {
    if (!HASH_RE.test(record.payloadRef || '') || !HASH_RE.test(record.payloadSha256 || '')) {
      throw new Error('ledger_payload_reference_invalid');
    }
    if (record.payloadRef !== sha256(record.taskId + '\0' + record.payloadSha256)) {
      throw new Error('ledger_payload_reference_mismatch');
    }
    const file = path.join(payloadDir, record.payloadRef + '.json');
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > MAX_RECORD_BYTES) {
      throw new Error('ledger_payload_file_unsafe');
    }
    const bytes = fs.readFileSync(file);
    if (sha256(bytes) !== record.payloadSha256) throw new Error('ledger_payload_hash_mismatch');
    let task;
    try { task = JSON.parse(bytes.toString('utf8')); }
    catch { throw new Error('ledger_payload_corrupt'); }
    if (!task || task.id !== record.taskId) throw new Error('ledger_payload_task_identity_mismatch');
    return task;
  }

  function readJournal() {
    if (!fs.existsSync(target)) return { tasks: new Map(), eventCount: 0, lastEventHash: ZERO_HASH, legacyRecordCount: 0 };
    const buffer = fs.readFileSync(target);
    if (buffer.length === 0) return { tasks: new Map(), eventCount: 0, lastEventHash: ZERO_HASH, legacyRecordCount: 0 };
    const lastNewline = buffer.lastIndexOf(0x0a);
    if (lastNewline !== buffer.length - 1) {
      const error = new Error('ledger_incomplete_tail');
      error.code = 'ledger_incomplete_tail';
      error.incompleteTailBytes = buffer.length - (lastNewline + 1);
      throw error;
    }

    const tasks = new Map();
    let previousHash = ZERO_HASH;
    let eventCount = 0;
    let legacyRecordCount = 0;
    let seenV2 = false;
    const lines = buffer.toString('utf8').split('\n');
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      if (!line) continue;
      if (Buffer.byteLength(line) > MAX_RECORD_BYTES) throw new Error('ledger_record_too_large_at_line_' + (index + 1));
      let record;
      try { record = JSON.parse(line); }
      catch { throw new Error('ledger_corrupt_record_at_line_' + (index + 1)); }

      if (record && record.v === 1 && record.task && typeof record.task.id === 'string' && record.task.id) {
        if (seenV2) throw new Error('ledger_legacy_record_after_v2');
        tasks.set(record.task.id, record.task);
        previousHash = sha256(Buffer.from(line, 'utf8'));
        legacyRecordCount++;
        eventCount++;
        continue;
      }

      if (!record || record.v !== 2 || !Number.isSafeInteger(record.seq) || record.seq !== eventCount + 1 ||
          typeof record.taskId !== 'string' || !record.taskId ||
          !HASH_RE.test(record.payloadRef || '') || !HASH_RE.test(record.payloadSha256 || '') ||
          typeof record.state !== 'string' || typeof record.updatedAt !== 'string' ||
          record.previousHash !== previousHash || !HASH_RE.test(record.eventId || '') ||
          !HASH_RE.test(record.eventHash || '')) {
        throw new Error('ledger_invalid_record_at_line_' + (index + 1));
      }
      const unsigned = { ...record };
      delete unsigned.eventHash;
      if (sha256(canonical(unsigned)) !== record.eventHash) throw new Error('ledger_event_hash_mismatch_at_line_' + (index + 1));
      const eventIdentity = {
        v: record.v, seq: record.seq, taskId: record.taskId,
        payloadRef: record.payloadRef, payloadSha256: record.payloadSha256,
        state: record.state, updatedAt: record.updatedAt, previousHash: record.previousHash
      };
      if (sha256(canonical(eventIdentity)).slice(0, 32) !== record.eventId) {
        throw new Error('ledger_event_identity_mismatch_at_line_' + (index + 1));
      }
      const task = readPayload(record);
      tasks.set(record.taskId, task);
      previousHash = record.eventHash;
      eventCount++;
      seenV2 = true;
    }
    return { tasks, eventCount, lastEventHash: previousHash, legacyRecordCount };
  }

  function load() {
    return withLock(() => Array.from(readJournal().tasks.values()));
  }

  function save(task) {
    if (!task || typeof task.id !== 'string' || !task.id) throw new Error('ledger_task_id_required');
    return withLock(() => {
      const journal = readJournal();
      const { payloadRef, payloadSha256 } = persistTask(task);
      const unsigned = {
        v: 2,
        seq: journal.eventCount + 1,
        taskId: task.id,
        payloadRef,
        payloadSha256,
        state: typeof task.state === 'string' ? task.state : 'unknown',
        updatedAt: typeof task.updatedAt === 'string' ? task.updatedAt : new Date().toISOString(),
        previousHash: journal.lastEventHash
      };
      const eventId = sha256(canonical(unsigned)).slice(0, 32);
      const event = { ...unsigned, eventId };
      event.eventHash = sha256(canonical(event));
      const line = JSON.stringify(event) + '\n';
      if (Buffer.byteLength(line) > MAX_RECORD_BYTES) throw new Error('ledger_record_too_large');
      const fd = fs.openSync(target, 'a', 0o600);
      try {
        const bytes = Buffer.from(line, 'utf8');
        let offset = 0;
        while (offset < bytes.length) offset += fs.writeSync(fd, bytes, offset, bytes.length - offset, null);
        fs.fsyncSync(fd);
      } finally { fs.closeSync(fd); }
      return task;
    });
  }

  function verify() {
    return withLock(() => {
      const journal = readJournal();
      return {
        ok: true,
        eventCount: journal.eventCount,
        taskCount: journal.tasks.size,
        lastEventHash: journal.lastEventHash,
        legacyRecordCount: journal.legacyRecordCount
      };
    });
  }

  return Object.freeze({ load, save, verify, filePath: target });
}

module.exports = { createTaskLedger };
