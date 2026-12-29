'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { sha256 } = require('../NativeCore/canonical.cjs');
const { validatePermanentInstance } = require('./schemas.cjs');
const { TransactionalStore } = require('./transactional-store.cjs');

class PermanentInstanceRegistry {
  constructor(filePath, options = {}) {
    this.filePath = filePath;
    this.store = options.store || new TransactionalStore(options.storePath || filePath + '.txnstore', options.storeOptions);
    this.instances = new Map(); this.recover();
  }
  _validate(item) {
    validatePermanentInstance(item);
    if (sha256({ id: item.id, serviceId: item.serviceId, name: item.name }) !== item.identityHash) throw new Error('INSTANCE_IDENTITY_MISMATCH');
    if (sha256(item.stateSnapshot) !== item.snapshotHash) throw new Error('INSTANCE_SNAPSHOT_TAMPERED');
  }
  recover() {
    let legacy = [];
    if (fs.existsSync(this.filePath)) {
      try { legacy = JSON.parse(fs.readFileSync(this.filePath, 'utf8')); } catch { throw new Error('INVALID_INSTANCE_STORE'); }
      if (!Array.isArray(legacy)) throw new Error('INVALID_INSTANCE_STORE');
      for (const item of legacy) this._validate(item);
    }
    let persisted = this.store.entries('instance:');
    if (!persisted.length && legacy.length) {
      for (const item of legacy) this.store.insertIfAbsent('instance:' + item.id, item, { txid: 'instance-migrate:' + item.id });
      persisted = this.store.entries('instance:');
    }
    for (const [key, item] of persisted) { this._validate(item); this.instances.set(key.slice(9), Object.freeze(item)); }
    this._writeLegacySnapshot();
  }
  persist() { this._writeLegacySnapshot(); }
  _writeLegacySnapshot() {
    const items = this.store.entries('instance:').map(([, item]) => item).sort((a, b) => a.id.localeCompare(b.id));
    this.instances = new Map(items.map(item => [item.id, Object.freeze(item)]));
    const dir = path.dirname(this.filePath); fs.mkdirSync(dir, { recursive: true });
    const tmp = this.filePath + '.' + process.pid + '.tmp';
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(items)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, this.filePath);
    let dirFd;
    try { dirFd = fs.openSync(dir, 'r'); fs.fsyncSync(dirFd); }
    catch (error) { if (!['EINVAL', 'ENOTSUP', 'EISDIR', 'EPERM', 'EACCES'].includes(error.code)) throw error; }
    finally { if (dirFd !== undefined) fs.closeSync(dirFd); }
  }
  create({ id, serviceId, name, stateSnapshot = {} }) {
    const item = { id, serviceId, name, identityHash: sha256({ id, serviceId, name }), snapshotHash: sha256(stateSnapshot), stateSnapshot, heartbeatUtc: new Date().toISOString(), revision: 0 };
    this._validate(item);
    const result = this.store.insertIfAbsent('instance:' + id, item, { txid: 'instance-create:' + id });
    if (!result.inserted) throw new Error('INSTANCE_EXISTS');
    this._writeLegacySnapshot(); return this.get(id);
  }
  updateState(id, stateSnapshot) {
    const result = this.store.update('instance:' + id, old => {
      if (!old) throw new Error('INSTANCE_NOT_FOUND');
      const item = { ...old, stateSnapshot, snapshotHash: sha256(stateSnapshot), heartbeatUtc: new Date().toISOString(), revision: old.revision + 1 };
      this._validate(item); return item;
    });
    this._writeLegacySnapshot(); return result.value;
  }
  heartbeat(id, now = new Date().toISOString()) {
    const result = this.store.update('instance:' + id, old => {
      if (!old) throw new Error('INSTANCE_NOT_FOUND');
      const item = { ...old, heartbeatUtc: now, revision: old.revision + 1 }; this._validate(item); return item;
    });
    this._writeLegacySnapshot(); return result.value;
  }
  get(id) { const item = this.store.get('instance:' + id); if (item) this.instances.set(id, Object.freeze(item)); return item || null; }
  resume(id) {
    const item = this.get(id); if (!item) throw new Error('INSTANCE_NOT_FOUND');
    return { id: item.id, serviceId: item.serviceId, name: item.name, stateSnapshot: item.stateSnapshot, revision: item.revision };
  }
}
module.exports = { PermanentInstanceRegistry };
