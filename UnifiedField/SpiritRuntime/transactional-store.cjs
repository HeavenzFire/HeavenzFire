'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { sha256, canonicalJson } = require('../NativeCore/canonical.cjs');

const VERSION = 1;
const sleepCell = new Int32Array(new SharedArrayBuffer(4));

function cloneJson(value) { return JSON.parse(canonicalJson(value)); }
function syncDirectory(dir) {
  let fd;
  try { fd = fs.openSync(dir, 'r'); fs.fsyncSync(fd); }
  catch (error) { if (!['EINVAL', 'ENOTSUP', 'EISDIR', 'EPERM', 'EACCES'].includes(error.code)) throw error; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}
function checkedRecord(body) { return { ...body, checksum: sha256(body) }; }
function verifyRecord(record, label) {
  if (!record || typeof record !== 'object' || Array.isArray(record) || typeof record.checksum !== 'string') throw new Error(label + '_MALFORMED');
  const { checksum, ...body } = record;
  if (sha256(body) !== checksum) throw new Error(label + '_CHECKSUM_MISMATCH');
  return body;
}

class TransactionalStore {
  constructor(filePath, options = {}) {
    if (typeof filePath !== 'string' || !filePath.trim()) throw new TypeError('STORE_PATH_REQUIRED');
    this.filePath = path.resolve(filePath);
    this.snapshotPath = this.filePath + '.snapshot';
    this.walPath = this.filePath + '.wal';
    this.lockPath = this.filePath + '.lock';
    this.lockTimeoutMs = options.lockTimeoutMs ?? 15000;
    this.staleLockMs = options.staleLockMs ?? 30000;
    this.compactEvery = options.compactEvery ?? 256;
    this.faultInjector = typeof options.faultInjector === 'function' ? options.faultInjector : null;
    this.state = Object.create(null);
    this.txids = new Set();
    this.sequence = 0;
    this.snapshotSequence = 0;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    this._withLock(() => this._recover());
  }

  _fault(point, detail = {}) { if (this.faultInjector) this.faultInjector(point, detail); }

  _withLock(fn) {
    const token = crypto.randomUUID();
    const started = Date.now();
    let fd;
    while (fd === undefined) {
      try {
        fd = fs.openSync(this.lockPath, 'wx', 0o600);
        const owner = { pid: process.pid, host: require('node:os').hostname(), createdMs: Date.now(), token };
        fs.writeFileSync(fd, JSON.stringify(owner));
        fs.fsyncSync(fd);
      } catch (error) {
        if (fd !== undefined) { try { fs.closeSync(fd); } catch {} fd = undefined; }
        if (error.code !== 'EEXIST') throw error;
        this._removeStaleLock();
        if (Date.now() - started >= this.lockTimeoutMs) throw new Error('STORE_LOCK_TIMEOUT');
        Atomics.wait(sleepCell, 0, 0, 10);
      }
    }
    try { return fn(); }
    finally {
      try { fs.closeSync(fd); } finally {
        try {
          const current = JSON.parse(fs.readFileSync(this.lockPath, 'utf8'));
          if (current.token === token) fs.unlinkSync(this.lockPath);
        } catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
      }
    }
  }

  _removeStaleLock() {
    let raw, stat;
    try { raw = fs.readFileSync(this.lockPath, 'utf8'); stat = fs.statSync(this.lockPath); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    let owner;
    try { owner = JSON.parse(raw); }
    catch {
      if (Date.now() - stat.mtimeMs < this.staleLockMs) return;
      try { fs.unlinkSync(this.lockPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      return;
    }
    if (!Number.isSafeInteger(owner.pid) || owner.pid < 1 || typeof owner.host !== 'string' || typeof owner.token !== 'string') {
      if (Date.now() - stat.mtimeMs < this.staleLockMs) return;
      try { fs.unlinkSync(this.lockPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      return;
    }
    if (owner.host !== require('node:os').hostname()) return;
    let alive = true;
    try { process.kill(owner.pid, 0); }
    catch (error) { if (error.code === 'ESRCH') alive = false; else if (error.code !== 'EPERM') throw error; }
    if (alive) return;
    const current = (() => { try { return fs.readFileSync(this.lockPath, 'utf8'); } catch { return null; } })();
    if (current === raw) { try { fs.unlinkSync(this.lockPath); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
  }

  _readSnapshot() {
    if (!fs.existsSync(this.snapshotPath)) return { sequence: 0, state: Object.create(null), txids: [] };
    let snapshot;
    try { snapshot = JSON.parse(fs.readFileSync(this.snapshotPath, 'utf8')); }
    catch { throw new Error('STORE_SNAPSHOT_MALFORMED'); }
    const body = verifyRecord(snapshot, 'STORE_SNAPSHOT');
    if (body.version !== VERSION || !Number.isSafeInteger(body.sequence) || body.sequence < 0 || !body.state || typeof body.state !== 'object' || Array.isArray(body.state) || !Array.isArray(body.txids)) throw new Error('STORE_SNAPSHOT_INVALID');
    return body;
  }

  _fileFingerprint(filePath) {
    try {
      const stat = fs.statSync(filePath, { bigint: true });
      return stat.size.toString() + ':' + stat.mtimeNs.toString() + ':' + stat.ino.toString();
    } catch (error) { if (error.code === 'ENOENT') return 'missing'; throw error; }
  }

  _rememberFiles() {
    this.observedWal = this._fileFingerprint(this.walPath);
    this.observedSnapshot = this._fileFingerprint(this.snapshotPath);
  }

  _refreshIfChanged() {
    if (this.observedWal !== this._fileFingerprint(this.walPath) ||
        this.observedSnapshot !== this._fileFingerprint(this.snapshotPath)) this._recover();
  }

  _recover() {
    const snapshot = this._readSnapshot();
    this.sequence = snapshot.sequence;
    this.snapshotSequence = snapshot.sequence;
    this.state = Object.assign(Object.create(null), snapshot.state);
    this.txids = new Set(snapshot.txids);
    if (!fs.existsSync(this.walPath)) { this._rememberFiles(); return; }
    const bytes = fs.readFileSync(this.walPath);
    const lastNewline = bytes.lastIndexOf(0x0a);
    const completeLength = lastNewline + 1;
    if (completeLength !== bytes.length) {
      const fd = fs.openSync(this.walPath, 'r+');
      try { fs.ftruncateSync(fd, completeLength); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    }
    if (completeLength === 0) return;
    const lines = bytes.subarray(0, completeLength).toString('utf8').split('\n');
    const prepared = new Map();
    for (let i = 0; i < lines.length - 1; i++) {
      let parsed;
      try { parsed = JSON.parse(lines[i]); } catch { throw new Error('STORE_WAL_MALFORMED_RECORD'); }
      const body = verifyRecord(parsed, 'STORE_WAL');
      if (body.version !== VERSION || !Number.isSafeInteger(body.sequence) || body.sequence < 1 || typeof body.txid !== 'string' || !body.txid) throw new Error('STORE_WAL_INVALID_RECORD');
      if (body.type === 'prepare') {
        if (!Array.isArray(body.operations)) throw new Error('STORE_WAL_INVALID_PREPARE');
        prepared.set(body.txid, { ...body, checksum: parsed.checksum });
      } else if (body.type === 'commit') {
        const prep = prepared.get(body.txid);
        if (!prep || prep.sequence !== body.sequence || prep.checksum !== body.prepareChecksum) throw new Error('STORE_WAL_COMMIT_WITHOUT_PREPARE');
        prepared.delete(body.txid);
        if (body.sequence <= this.snapshotSequence) continue;
        if (body.sequence !== this.sequence + 1) throw new Error('STORE_WAL_SEQUENCE_GAP');
        if (!this.txids.has(body.txid)) {
          for (const op of prep.operations) this._apply(op);
          this.txids.add(body.txid);
        }
        this.sequence = body.sequence;
      } else throw new Error('STORE_WAL_UNKNOWN_RECORD');
    }
    this._rememberFiles();
  }

  _apply(op) {
    if (!op || typeof op.key !== 'string' || !op.key) throw new Error('STORE_OPERATION_INVALID');
    if (op.type === 'set') this.state[op.key] = cloneJson(op.value);
    else if (op.type === 'delete') delete this.state[op.key];
    else throw new Error('STORE_OPERATION_INVALID');
  }

  _append(record, sync) {
    const fd = fs.openSync(this.walPath, 'a', 0o600);
    try { fs.writeSync(fd, JSON.stringify(record) + '\n'); if (sync) fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
  }

  _normalizeOperations(operations) {
    if (!Array.isArray(operations) || operations.length === 0) throw new TypeError('STORE_OPERATIONS_REQUIRED');
    return operations.map(op => {
      if (!op || !['set', 'delete'].includes(op.type) || typeof op.key !== 'string' || !op.key) throw new TypeError('STORE_OPERATION_INVALID');
      if (op.type === 'set') return { type: 'set', key: op.key, value: cloneJson(op.value) };
      return { type: 'delete', key: op.key };
    });
  }

  _commitLocked(normalized, txid) {
    if (this.txids.has(txid)) return { txid, sequence: this.sequence, duplicate: true };
    const sequence = this.sequence + 1;
    const walExisted = fs.existsSync(this.walPath);
    const prepare = checkedRecord({ version: VERSION, type: 'prepare', sequence, txid, operations: normalized });
    this._fault('beforeJournalAppend', { txid, sequence });
    const commit = checkedRecord({ version: VERSION, type: 'commit', sequence, txid, prepareChecksum: prepare.checksum });
    const journalFd = fs.openSync(this.walPath, 'a', 0o600);
    try {
      fs.writeSync(journalFd, JSON.stringify(prepare) + '\n');
      this._fault('afterAppendBeforeFsync', { txid, sequence });
      fs.writeSync(journalFd, JSON.stringify(commit) + '\n');
      fs.fsyncSync(journalFd);
    } finally { fs.closeSync(journalFd); }
    if (!walExisted) syncDirectory(path.dirname(this.walPath));
    this._applyAll(normalized);
    this.txids.add(txid);
    this.sequence = sequence;
    this._fault('afterFsyncBeforeSnapshotRename', { txid, sequence });
    if (this.compactEvery > 0 && this.sequence - this.snapshotSequence >= this.compactEvery) this._compactLocked();
    this._rememberFiles();
    return { txid, sequence, duplicate: false };
  }

  commit(operations, options = {}) {
    const normalized = this._normalizeOperations(operations);
    const txid = options.txid || crypto.randomUUID();
    if (typeof txid !== 'string' || !txid.trim()) throw new TypeError('STORE_TXID_INVALID');
    return this._withLock(() => { this._refreshIfChanged(); return this._commitLocked(normalized, txid); });
  }

  insertIfAbsent(key, value, options = {}) {
    if (typeof key !== 'string' || !key) throw new TypeError('STORE_KEY_INVALID');
    const txid = options.txid || crypto.randomUUID();
    return this._withLock(() => {
      this._refreshIfChanged();
      if (Object.prototype.hasOwnProperty.call(this.state, key)) return { inserted: false, value: cloneJson(this.state[key]), sequence: this.sequence };
      const result = this._commitLocked([{ type: 'set', key, value: cloneJson(value) }], txid);
      return { inserted: true, value: cloneJson(value), ...result };
    });
  }

  update(key, updater, options = {}) {
    if (typeof key !== 'string' || !key || typeof updater !== 'function') throw new TypeError('STORE_UPDATE_INVALID');
    const txid = options.txid || crypto.randomUUID();
    return this._withLock(() => {
      this._refreshIfChanged();
      const current = Object.prototype.hasOwnProperty.call(this.state, key) ? cloneJson(this.state[key]) : undefined;
      const next = updater(current);
      if (next === undefined) return { changed: false, value: current, sequence: this.sequence };
      const result = this._commitLocked([{ type: 'set', key, value: cloneJson(next) }], txid);
      return { changed: true, value: cloneJson(next), ...result };
    });
  }

  _applyAll(operations) { for (const op of operations) this._apply(op); }

  _compactLocked() {
    const body = { version: VERSION, sequence: this.sequence, state: this.state, txids: [...this.txids].sort() };
    const snapshot = checkedRecord(body);
    const tmp = this.snapshotPath + '.' + process.pid + '.' + crypto.randomUUID() + '.tmp';
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try { fs.writeSync(fd, JSON.stringify(snapshot)); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    this._fault('duringCompaction', { sequence: this.sequence, tempPath: tmp });
    fs.renameSync(tmp, this.snapshotPath);
    syncDirectory(path.dirname(this.snapshotPath));
    this.snapshotSequence = this.sequence;
    const walFd = fs.openSync(this.walPath, 'w', 0o600);
    try { fs.fsyncSync(walFd); } finally { fs.closeSync(walFd); }
    syncDirectory(path.dirname(this.walPath));
    this._rememberFiles();
  }

  compact() { return this._withLock(() => { this._refreshIfChanged(); this._compactLocked(); return this.sequence; }); }
  get(key) { return this._withLock(() => { this._refreshIfChanged(); return Object.prototype.hasOwnProperty.call(this.state, key) ? cloneJson(this.state[key]) : undefined; }); }
  entries(prefix = '') { return this._withLock(() => { this._refreshIfChanged(); return Object.entries(this.state).filter(([key]) => key.startsWith(prefix)).map(([key, value]) => [key, cloneJson(value)]); }); }
  get lastSequence() { return this._withLock(() => { this._refreshIfChanged(); return this.sequence; }); }
}

module.exports = { TransactionalStore };
