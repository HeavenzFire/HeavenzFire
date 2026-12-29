'use strict';
const STATES = Object.freeze(['IDLE', 'SPINNING', 'FINISHED', 'COMPACTED']);
const NEXT = Object.freeze({ IDLE: ['SPINNING'], SPINNING: ['FINISHED', 'COMPACTED'], FINISHED: ['SPINNING', 'IDLE'], COMPACTED: ['SPINNING', 'IDLE'] });
class SwarmOrchestrator {
  constructor({ brains, memory, integrations, contextLimit = 100000, compactAt = 0.85, summarize } = {}) {
    if (!Array.isArray(brains) || !brains.length || !memory || !integrations) throw new TypeError('ORCHESTRATOR_DEPENDENCIES_REQUIRED');
    this.brains = [...brains]; this.memory = memory; this.integrations = integrations;
    this.contextLimit = contextLimit; this.compactAt = compactAt; this.summarize = summarize || (t => JSON.stringify(t));
    this.threads = new Map(); this.cursor = 0; this.sequence = 0;
  }
  _transition(thread, next) {
    if (!NEXT[thread.state] || !NEXT[thread.state].includes(next)) throw new Error('INVALID_THREAD_TRANSITION:' + thread.state + '->' + next);
    thread.state = next; thread.updatedAt = Date.now();
  }
  addThread(id, payload = {}) {
    if (this.threads.has(id)) throw new Error('THREAD_EXISTS');
    this.threads.set(id, { id, state: 'IDLE', brain: null, contextTokens: 0, payload, summary: null, promise: null, updatedAt: Date.now() });
    this.memory.saveThread(id, this.threads.get(id)); return this.threads.get(id);
  }
  nextBrain() { const brain = this.brains[this.cursor % this.brains.length]; this.cursor = (this.cursor + 1) % this.brains.length; return brain; }
  rotate() {
    if (this.integrations.killSwitch) return { scheduled: false, reason: 'SWARM_HALTED' };
    const thread = [...this.threads.values()].find(t => t.state === 'IDLE' || t.state === 'FINISHED' || t.state === 'COMPACTED');
    if (!thread) return { scheduled: false, reason: 'NO_RUNNABLE_THREAD' };
    this._transition(thread, 'SPINNING');
    thread.brain = this.nextBrain(); thread.sequence = ++this.sequence;
    this.memory.saveThread(thread.id, thread);
    return { scheduled: true, threadId: thread.id, brain: thread.brain, sequence: thread.sequence };
  }
  async run(threadId, worker) {
    const t = this.threads.get(threadId); if (!t || t.state !== 'SPINNING') throw new Error('THREAD_NOT_SPINNING');
    if (t.promise) return t.promise;
    const execute = Promise.resolve().then(() => worker({ ...t, payload: structuredClone(t.payload), summary: t.summary }));
    t.promise = execute.then(async result => {
      t.payload = result && result.payload !== undefined ? result.payload : t.payload;
      t.contextTokens = result && Number.isFinite(result.contextTokens) ? result.contextTokens : t.contextTokens;
      if (t.contextTokens / this.contextLimit >= this.compactAt) {
        const summary = await this.summarize({ id: t.id, payload: t.payload, priorSummary: t.summary, contextTokens: t.contextTokens });
        t.summary = summary; this._transition(t, 'COMPACTED');
        // Persist the complete post-worker state before writing its checkpoint.
        // A crash between these durable commits can lose a checkpoint, never thread state.
        this.memory.saveThread(t.id, { ...t, promise: null });
        this.memory.compact(summary);
      } else {
        this._transition(t, 'FINISHED');
        this.memory.saveThread(t.id, { ...t, promise: null });
      }
      return result;
    }).catch(error => {
      if (t.state === 'SPINNING') this._transition(t, 'FINISHED');
      t.lastError = String(error.message || error);
      this.memory.saveThread(t.id, { ...t, promise: null }); throw error;
    }).finally(() => { t.promise = null; });
    return t.promise;
  }
  restart(threadId) {
    const persisted = this.memory.recover().state.threads[threadId];
    if (!persisted) throw new Error('THREAD_NOT_FOUND');
    const thread = { ...persisted, promise: null };
    if (thread.state === 'SPINNING') thread.state = thread.summary ? 'COMPACTED' : 'IDLE';
    this.threads.set(threadId, thread); return thread;
  }
  snapshot() { return [...this.threads.values()].map(({ promise, ...t }) => ({ ...t })); }
}
module.exports = { STATES, SwarmOrchestrator };
