'use strict';
const { TransactionalStore } = require('./transactional-store.cjs');
const { sha256 } = require('../NativeCore/canonical.cjs');
class MirrorMemory {
  constructor(options = {}) {
    if (!options.store && !options.storePath) throw new TypeError('MIRROR_MEMORY_STORE_REQUIRED');
    this.store = options.store || new TransactionalStore(options.storePath, options.storeOptions);
    this.key = options.key || 'mirror:memory';
    this.checkpointKey = this.key + ':checkpoint';
    this.state = this.store.get(this.key) || { revision: 0, threads: {}, events: [] };
    this.checkpoint = this.store.get(this.checkpointKey) || null;
  }
  _persist(next) {
    this.store.commit([{ type: 'set', key: this.key, value: next }]);
    this.state = next;
    return next;
  }
  saveThread(threadId, snapshot) {
    if (typeof threadId !== 'string' || !threadId || !snapshot || typeof snapshot !== 'object') throw new TypeError('MIRROR_THREAD_SNAPSHOT_INVALID');
    const threads = { ...this.state.threads, [threadId]: structuredClone(snapshot) };
    return this._persist({ ...this.state, revision: this.state.revision + 1, threads });
  }
  appendEvent(event) {
    const item = { ...structuredClone(event), eventHash: sha256(event) };
    return this._persist({ ...this.state, revision: this.state.revision + 1, events: [...this.state.events, item] });
  }
  compact(summary) {
    if (typeof summary !== 'string' || !summary.trim()) throw new TypeError('MIRROR_SUMMARY_REQUIRED');
    const body = { revision: this.state.revision, summary, threads: this.state.threads, eventCount: this.state.events.length };
    const checkpoint = { ...body, checkpointHash: sha256(body) };
    this.store.commit([{ type: 'set', key: this.checkpointKey, value: checkpoint }]);
    this.checkpoint = checkpoint;
    return checkpoint;
  }
  recover() {
    const state = this.store.get(this.key) || { revision: 0, threads: {}, events: [] };
    const checkpoint = this.store.get(this.checkpointKey) || null;
    if (checkpoint) {
      const { checkpointHash, ...body } = checkpoint;
      if (sha256(body) !== checkpointHash) throw new Error('MIRROR_CHECKPOINT_CORRUPT');
    }
    this.state = state; this.checkpoint = checkpoint;
    return { state: structuredClone(state), checkpoint: checkpoint && structuredClone(checkpoint) };
  }
  rollbackToCheckpoint() {
    if (!this.checkpoint) throw new Error('MIRROR_CHECKPOINT_UNAVAILABLE');
    const threads = structuredClone(this.checkpoint.threads);
    return this._persist({ ...this.state, revision: this.state.revision + 1, threads });
  }
}
module.exports = { MirrorMemory };
