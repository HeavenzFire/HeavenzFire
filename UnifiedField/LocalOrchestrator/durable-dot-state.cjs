'use strict';

// Single-writer durable Dot ledger. Every accepted transition is appended and fsynced
// before it is exposed to the scheduler. Snapshot is an optimization; WAL is authoritative.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function stable(value) { return JSON.stringify(value); }
function digest(value) { return crypto.createHash('sha256').update(stable(value)).digest('hex'); }

function createDurableDotState(options = {}) {
  const dir = path.resolve(options.dir || '.heavenzfire-swarm-state');
  const walPath = path.join(dir, 'dots.wal.jsonl');
  const snapshotPath = path.join(dir, 'dots.snapshot.json');
  const lockPath = path.join(dir, 'writer.lock');
  fs.mkdirSync(dir, { recursive: true });
  let lockFd;
  function acquireWriterLock(retry = true) {
    try { return fs.openSync(lockPath, 'wx', 0o600); }
    catch (error) {
      if (error.code !== 'EEXIST' || !retry) throw new Error('durable_dot_state_writer_already_active');
      let owner;
      try { owner = JSON.parse(fs.readFileSync(lockPath, 'utf8')); }
      catch { throw new Error('durable_dot_state_writer_lock_unreadable'); }
      if (!Number.isSafeInteger(owner.pid) || owner.pid < 1) throw new Error('durable_dot_state_writer_lock_invalid');
      try { process.kill(owner.pid, 0); throw new Error('durable_dot_state_writer_already_active'); }
      catch (probeError) {
        if (probeError.message === 'durable_dot_state_writer_already_active') throw probeError;
        if (probeError.code !== 'ESRCH') throw new Error('durable_dot_state_writer_owner_unverifiable');
      }
      try { fs.unlinkSync(lockPath); } catch (unlinkError) { if (unlinkError.code !== 'ENOENT') throw unlinkError; }
      return acquireWriterLock(false);
    }
  }
  lockFd = acquireWriterLock();
  fs.writeSync(lockFd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
  fs.fsyncSync(lockFd);

  let sequence = 0;
  let previousHash = '0'.repeat(64);
  const records = new Map();
  const terminal = new Map();
  let closed = false;

  function apply(event) {
    if (!event || !Number.isSafeInteger(event.sequence) || event.sequence !== sequence + 1 ||
        event.previousHash !== previousHash || typeof event.hash !== 'string') {
      throw new Error('durable_dot_state_chain_invalid');
    }
    const body = { sequence: event.sequence, previousHash: event.previousHash, type: event.type, dotId: event.dotId, data: event.data };
    if (digest(body) !== event.hash) throw new Error('durable_dot_state_hash_invalid');
    if (typeof event.dotId !== 'string' || !event.dotId) throw new Error('durable_dot_state_dot_id_invalid');
    const prior = records.get(event.dotId) || { attempts: 0, state: 'pending' };
    if (event.type === 'assigned') {
      if (terminal.has(event.dotId)) return;
      records.set(event.dotId, { ...prior, state: 'running', attempts: Math.max(prior.attempts, event.data.attempt || 1), lease: event.data });
    } else if (event.type === 'requeued') {
      if (!terminal.has(event.dotId)) records.set(event.dotId, { ...prior, state: 'pending', lease: null, recoveryCount: (prior.recoveryCount || 0) + 1 });
    } else if (event.type === 'completed') {
      const existing = terminal.get(event.dotId);
      if (!existing) {
        terminal.set(event.dotId, event.data.receipt);
        records.set(event.dotId, { ...prior, state: 'completed', lease: null, receipt: event.data.receipt });
      } else if (stable(existing) !== stable(event.data.receipt)) {
        throw new Error('durable_dot_state_conflicting_terminal_receipt');
      }
    } else if (event.type === 'failed') {
      if (!terminal.has(event.dotId)) records.set(event.dotId, { ...prior, state: 'failed', error: event.data.error || 'failed' });
    } else {
      throw new Error('durable_dot_state_event_type_invalid');
    }
    sequence = event.sequence;
    previousHash = event.hash;
  }

  function loadSnapshot() {
    if (!fs.existsSync(snapshotPath)) return;
    const snap = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
    if (snap.schema !== 'heavenzfire.dot-state.snapshot.v1' || !Array.isArray(snap.records) ||
        !Array.isArray(snap.terminal) || !Number.isSafeInteger(snap.sequence) ||
        typeof snap.previousHash !== 'string') throw new Error('durable_dot_state_snapshot_invalid');
    sequence = snap.sequence;
    previousHash = snap.previousHash;
    for (const [id, value] of snap.records) records.set(id, value);
    for (const [id, receipt] of snap.terminal) terminal.set(id, receipt);
  }

  function replayWal() {
    if (!fs.existsSync(walPath)) return;
    const fd = fs.openSync(walPath, 'r+');
    try {
      const raw = fs.readFileSync(fd, 'utf8');
      const lastNewline = raw.lastIndexOf('\\n');
      const complete = lastNewline < 0 ? '' : raw.slice(0, lastNewline + 1);
      if (complete.length !== raw.length) {
        fs.ftruncateSync(fd, Buffer.byteLength(complete));
        fs.fsyncSync(fd);
      }
      for (const line of complete.split('\\n').filter(Boolean)) {
        const event = JSON.parse(line);
        if (event.sequence <= sequence) continue;
        apply(event);
      }
    } finally { fs.closeSync(fd); }
  }

  loadSnapshot();
  replayWal();

  function append(type, dotId, data = {}) {
    if (closed) throw new Error('durable_dot_state_closed');
    const walExisted = fs.existsSync(walPath);
    if (type === 'completed' && terminal.has(dotId)) {
      if (stable(terminal.get(dotId)) === stable(data.receipt)) return { duplicate: true, dotId };
      throw new Error('durable_dot_state_conflicting_terminal_receipt');
    }
    const body = { sequence: sequence + 1, previousHash, type, dotId, data };
    const event = { ...body, hash: digest(body) };
    const fd = fs.openSync(walPath, 'a', 0o600);
    try { fs.writeSync(fd, stable(event) + '\\n'); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    if (!walExisted) {
      const dirFd = fs.openSync(dir, 'r');
      try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
    }
    apply(event);
    return event;
  }

  function snapshot() {
    if (closed) throw new Error('durable_dot_state_closed');
    const value = {
      schema: 'heavenzfire.dot-state.snapshot.v1',
      sequence, previousHash,
      records: [...records.entries()],
      terminal: [...terminal.entries()],
      writtenAt: new Date().toISOString()
    };
    const temp = snapshotPath + '.tmp-' + process.pid;
    const fd = fs.openSync(temp, 'w', 0o600);
    try { fs.writeSync(fd, JSON.stringify(value)); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    fs.renameSync(temp, snapshotPath);
    const dirFd = fs.openSync(dir, 'r');
    try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
    const walFd = fs.openSync(walPath, 'w', 0o600);
    try { fs.fsyncSync(walFd); } finally { fs.closeSync(walFd); }
    return { sequence, records: records.size, completed: terminal.size };
  }

  function close() {
    if (closed) return;
    closed = true;
    try { fs.closeSync(lockFd); } finally { fs.unlinkSync(lockPath); }
  }

  return {
    append, snapshot, close,
    get: id => records.get(id) || null,
    getTerminal: id => terminal.get(id) || null,
    completedIds: () => new Set(terminal.keys()),
    pendingIds: () => [...records.entries()].filter(([, r]) => r.state !== 'completed').map(([id]) => id),
    stats: () => ({ sequence, records: records.size, completed: terminal.size, running: [...records.values()].filter(r => r.state === 'running').length })
  };
}

module.exports = { createDurableDotState };
