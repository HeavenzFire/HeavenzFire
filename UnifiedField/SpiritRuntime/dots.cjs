'use strict';
const { validateDot } = require('./schemas.cjs');
const { sha256 } = require('../NativeCore/canonical.cjs');
const { TransactionalStore } = require('./transactional-store.cjs');
const NEXT = { PENDING: ['LEASED'], LEASED: ['LEASED', 'RUNNING', 'PENDING', 'FAILED'], RUNNING: ['COMMITTED', 'FAILED', 'PENDING'], COMMITTED: [], FAILED: [] };
function makeDot({ id, serviceId, payload, leaseExpiresUtc = new Date(0).toISOString() }) {
  const dot = { id, serviceId, payloadHash: sha256(payload), state: 'PENDING', leaseExpiresUtc, attemptCount: 0, receiptHash: null };
  validateDot(dot); return Object.freeze(dot);
}
function transitionDot(dot, to, { leaseOwner, leaseExpiresUtc, receipt } = {}) {
  validateDot(dot); if (!NEXT[dot.state].includes(to)) throw new Error('INVALID_DOT_TRANSITION:' + dot.state + '->' + to);
  const next = { ...dot, state: to };
  if (to === 'LEASED') { if (!leaseOwner || !leaseExpiresUtc || !Number.isFinite(Date.parse(leaseExpiresUtc))) throw new TypeError('lease owner and valid expiry required'); next.leaseOwner = leaseOwner; next.leaseExpiresUtc = leaseExpiresUtc; next.attemptCount++; }
  if (to === 'RUNNING' && !next.leaseOwner) throw new Error('LEASE_REQUIRED');
  if (to === 'PENDING') { delete next.leaseOwner; next.leaseExpiresUtc = new Date(0).toISOString(); }
  if (to === 'COMMITTED' || to === 'FAILED') { if (!receipt) throw new TypeError('terminal transition requires receipt'); next.receiptHash = sha256(receipt); delete next.leaseOwner; }
  validateDot(next); return Object.freeze(next);
}
class DotQueue {
  constructor(options = {}) {
    this.items = new Map();
    this.store = options.store || (options.storePath ? new TransactionalStore(options.storePath, options.storeOptions) : null);
    if (this.store) for (const [key, value] of this.store.entries('dot:')) { validateDot(value); this.items.set(key.slice(4), Object.freeze(value)); }
  }
  _save(dot) { if (this.store) this.store.commit([{ type: 'set', key: 'dot:' + dot.id, value: dot }]); }
  enqueue(dot) {
    validateDot(dot);
    if (this.store) { const result = this.store.insertIfAbsent('dot:' + dot.id, dot); if (!result.inserted) return false; }
    else if (this.items.has(dot.id)) return false;
    this.items.set(dot.id, dot); return true;
  }
  get(id) {
    const value = this.store ? this.store.get('dot:' + id) : this.items.get(id);
    if (value) this.items.set(id, Object.freeze(value));
    return value || null;
  }
  _transition(id, transition) {
    if (!this.store) { const next = transition(this.get(id)); this.items.set(id, next); return next; }
    const result = this.store.update('dot:' + id, current => {
      if (!current) throw new Error('DOT_NOT_FOUND');
      return transition(current);
    });
    this.items.set(id, Object.freeze(result.value)); return result.value;
  }
  claim(id, worker, leaseMs = 30000, now = Date.now()) {
    return this._transition(id, d => {
      if (d.state !== 'PENDING' && !(d.state === 'LEASED' && Date.parse(d.leaseExpiresUtc) <= now)) throw new Error('DOT_NOT_CLAIMABLE');
      return transitionDot(d, 'LEASED', { leaseOwner: worker, leaseExpiresUtc: new Date(now + leaseMs).toISOString() });
    });
  }
  run(id) { return this._transition(id, d => transitionDot(d, 'RUNNING')); }
  finish(id, receipt, ok = true) { return this._transition(id, d => transitionDot(d, ok ? 'COMMITTED' : 'FAILED', { receipt })); }
}
module.exports = { makeDot, transitionDot, DotQueue };
