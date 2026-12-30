'use strict';

// Single-writer durable Dot ledger. Every accepted transition is appended and fsynced
// before it is exposed to the scheduler. Snapshot is an optimization; WAL is authoritative.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function stable(value) { return JSON.stringify(value); }
function digest(value) { return crypto.createHash('sha256').update(stable(value)).digest('hex'); }

// NTFS does not expose directory handles that Node can fsync; each data file is still fsynced.
function syncDirectoryMetadata(dir) {
  if (process.platform === 'win32') return;
  const dirFd = fs.openSync(dir, 'r');
  try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
}

function createDurableDotState(options = {}) {
  const dir = path.resolve(options.dir || '.heavenzfire-swarm-state');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const dirStat = fs.lstatSync(dir);
  if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) throw new Error('durable_dot_state_directory_must_be_real_directory');
  function assertRegularIfPresent(file) {
    try { const stat = fs.lstatSync(file); if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('durable_dot_state_file_must_be_regular'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const walPath = path.join(dir, 'dots.wal.jsonl');
  const snapshotPath = path.join(dir, 'dots.snapshot.json');
  const lockPath = path.join(dir, 'writer.lock');
  assertRegularIfPresent(path.join(dir, 'dots.wal.jsonl'));
  assertRegularIfPresent(path.join(dir, 'dots.snapshot.json'));
  assertRegularIfPresent(path.join(dir, 'writer.lock'));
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

  function validDotId(id) { return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(id); }
  function apply(event) {
    if (!event || !Number.isSafeInteger(event.sequence) || event.sequence !== sequence + 1 ||
        event.previousHash !== previousHash || typeof event.hash !== 'string') {
      throw new Error('durable_dot_state_chain_invalid');
    }
    const body = { sequence: event.sequence, previousHash: event.previousHash, type: event.type, dotId: event.dotId, data: event.data };
    if (digest(body) !== event.hash) throw new Error('durable_dot_state_hash_invalid');
    if (!validDotId(event.dotId) || !event.data || typeof event.data !== 'object' || Array.isArray(event.data)) throw new Error('durable_dot_state_event_invalid');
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

  function validateSnapshotEntries(snap) {
    if (!Array.isArray(snap.records) || !Array.isArray(snap.terminal) ||
        !Number.isSafeInteger(snap.sequence) || snap.sequence < 0 ||
        typeof snap.previousHash !== 'string' || !/^[a-f0-9]{64}$/.test(snap.previousHash) ||
        (snap.sequence === 0 && snap.previousHash !== '0'.repeat(64))) {
      throw new Error('durable_dot_state_snapshot_invalid');
    }
    const seenRecords = new Set(), seenTerminal = new Set();
    for (const pair of snap.records) {
      if (!Array.isArray(pair) || pair.length !== 2 || !validDotId(pair[0]) || seenRecords.has(pair[0]) ||
          !pair[1] || typeof pair[1] !== 'object' || Array.isArray(pair[1]) ||
          !['pending', 'running', 'completed', 'failed'].includes(pair[1].state) ||
          !Number.isSafeInteger(pair[1].attempts) || pair[1].attempts < 0 ||
          (pair[1].lease !== null && pair[1].lease !== undefined && (typeof pair[1].lease !== 'object' || Array.isArray(pair[1].lease)))) {
        throw new Error('durable_dot_state_snapshot_record_invalid');
      }
      seenRecords.add(pair[0]);
    }
    for (const pair of snap.terminal) {
      if (!Array.isArray(pair) || pair.length !== 2 || !validDotId(pair[0]) || seenTerminal.has(pair[0]) ||
          !pair[1] || typeof pair[1] !== 'object' || Array.isArray(pair[1])) {
        throw new Error('durable_dot_state_snapshot_terminal_invalid');
      }
      seenTerminal.add(pair[0]);
    }
  }

  function writeV2Snapshot(payload) {
    const value = { ...payload, schema: 'heavenzfire.dot-state.snapshot.v2' };
    value.checksum = digest(value);
    const temp = snapshotPath + '.migrate-' + process.pid;
    const fd = fs.openSync(temp, 'wx', 0o600);
    try { fs.writeSync(fd, JSON.stringify(value)); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    fs.renameSync(temp, snapshotPath);
    syncDirectoryMetadata(dir);
    return value;
  }

  function loadSnapshot() {
    if (!fs.existsSync(snapshotPath)) return;
    const snap = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
    if (!snap || !['heavenzfire.dot-state.snapshot.v1', 'heavenzfire.dot-state.snapshot.v2'].includes(snap.schema)) {
      throw new Error('durable_dot_state_snapshot_invalid');
    }
    validateSnapshotEntries(snap);
    if (snap.schema === 'heavenzfire.dot-state.snapshot.v2') {
      if (typeof snap.checksum !== 'string') throw new Error('durable_dot_state_snapshot_invalid');
      const { checksum, ...payload } = snap;
      if (digest(payload) !== checksum) throw new Error('durable_dot_state_snapshot_integrity_failure');
    } else {
      // V1 had no integrity field. Strictly validate its structure, then atomically
      // rewrite it as checksummed V2 before exposing any restored state.
      writeV2Snapshot({
        sequence: snap.sequence,
        previousHash: snap.previousHash,
        records: snap.records,
        terminal: snap.terminal,
        writtenAt: snap.writtenAt || new Date().toISOString(),
        migratedFrom: 'heavenzfire.dot-state.snapshot.v1',
        migratedAt: new Date().toISOString()
      });
    }
    sequence = snap.sequence;
    previousHash = snap.previousHash;
    for (const [id, value] of snap.records) records.set(id, value);
    for (const [id, receipt] of snap.terminal) terminal.set(id, receipt);
  }

  function replayWal() {
    if (!fs.existsSync(walPath)) return;
    const fd = fs.openSync(walPath, 'r+');
    let legacyLines = null;
    try {
      const raw = fs.readFileSync(fd, 'utf8');
      // Older builds emitted the two-character "\n" delimiter instead of
      // a physical JSONL newline. Read that format once, then normalize it.
      const legacyFormat = !raw.includes('\n') && raw.includes('\\n');
      const delimiter = legacyFormat ? '\\n' : '\n';
      const lastDelimiter = raw.lastIndexOf(delimiter);
      const complete = lastDelimiter < 0 ? '' : raw.slice(0, lastDelimiter + delimiter.length);
      if (complete.length !== raw.length) {
        fs.ftruncateSync(fd, Buffer.byteLength(complete));
        fs.fsyncSync(fd);
      }
      const lines = complete.split(delimiter).filter(Boolean);
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.sequence <= sequence) continue;
        apply(event);
      }
      if (legacyFormat && lines.length) legacyLines = lines;
    } finally { fs.closeSync(fd); }
    if (legacyLines) {
      const temp = walPath + '.normalize-' + process.pid;
      const out = fs.openSync(temp, 'wx', 0o600);
      try { fs.writeSync(out, legacyLines.join('\n') + '\n'); fs.fsyncSync(out); }
      finally { fs.closeSync(out); }
      fs.renameSync(temp, walPath);
      const dirFd = fs.openSync(dir, 'r');
      try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
    }
  }

  loadSnapshot();
  replayWal();

  function append(type, dotId, data = {}) {
    if (closed) throw new Error('durable_dot_state_closed');
    if (!['assigned', 'requeued', 'completed', 'failed'].includes(type) || !validDotId(dotId) || !data || typeof data !== 'object' || Array.isArray(data) || Buffer.byteLength(stable(data)) > 65536) throw new Error('durable_dot_state_event_invalid');
    if (type === 'assigned' && data.attempt !== undefined && (!Number.isSafeInteger(data.attempt) || data.attempt < 1 || data.attempt > 100)) throw new Error('durable_dot_state_attempt_invalid');
    if (type === 'completed' && (!data.receipt || typeof data.receipt !== 'object' || Array.isArray(data.receipt))) throw new Error('durable_dot_state_receipt_invalid');
    const walExisted = fs.existsSync(walPath);
    if (type === 'completed' && terminal.has(dotId)) {
      if (stable(terminal.get(dotId)) === stable(data.receipt)) return { duplicate: true, dotId };
      throw new Error('durable_dot_state_conflicting_terminal_receipt');
    }
    const body = { sequence: sequence + 1, previousHash, type, dotId, data };
    const event = { ...body, hash: digest(body) };
    const fd = fs.openSync(walPath, 'a', 0o600);
    try { fs.writeSync(fd, stable(event) + '\n'); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    if (!walExisted) syncDirectoryMetadata(dir);
    apply(event);
    return event;
  }

  function snapshot() {
    if (closed) throw new Error('durable_dot_state_closed');
    const value = {
      schema: 'heavenzfire.dot-state.snapshot.v2',
      sequence, previousHash,
      records: [...records.entries()],
      terminal: [...terminal.entries()],
      writtenAt: new Date().toISOString()
    };
    value.checksum = digest(value);
    const temp = snapshotPath + '.tmp-' + process.pid;
    const fd = fs.openSync(temp, 'w', 0o600);
    try { fs.writeSync(fd, JSON.stringify(value)); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    fs.renameSync(temp, snapshotPath);
    syncDirectoryMetadata(dir);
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
