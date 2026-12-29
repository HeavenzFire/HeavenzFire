'use strict';
const { sha256 } = require('../NativeCore/canonical.cjs');
class IntegrationRegistry {
  constructor(options = {}) {
    this.integrations = new Map(); this.audit = options.audit || (() => {});
    this.killSwitch = false; this.memory = options.memory || null;
  }
  register({ id, probe, enabled = true }) {
    if (typeof id !== 'string' || !id || typeof probe !== 'function') throw new TypeError('INTEGRATION_INVALID');
    this.integrations.set(id, { id, probe, enabled, health: 'degraded', checkedAt: null }); return id;
  }
  async check(id, now = new Date().toISOString()) {
    const item = this.integrations.get(id); if (!item) throw new Error('INTEGRATION_NOT_FOUND');
    if (!item.enabled) { item.health = 'down'; item.checkedAt = now; return item.health; }
    try { const result = await item.probe(); item.health = result === true || result === 'healthy' ? 'healthy' : 'degraded'; }
    catch { item.health = 'down'; }
    item.checkedAt = now; return item.health;
  }
  async checkAll(now) { const out = {}; for (const id of [...this.integrations.keys()].sort()) out[id] = await this.check(id, now); return out; }
  async executeSpecialist({ registry, request, handler }) {
    if (this.killSwitch) throw new Error('SWARM_HALTED');
    const started = process.hrtime.bigint();
    const auth = registry.authorize(request);
    let outcome = auth.allowed ? 'PREPARED' : 'DENIED', result = null;
    try {
      if (!auth.allowed) throw new Error(auth.reason);
      if (typeof handler !== 'function') throw new TypeError('SPECIALIST_HANDLER_REQUIRED');
      result = await handler();
      outcome = 'SUCCESS';
      return result;
    } catch (error) { outcome = auth.allowed ? 'FAILED' : 'DENIED'; throw error; }
    finally {
      const receiptBody = { contractId: request.contractId, action: request.action, permission: request.permission, outcome, reason: auth.reason, elapsedMs: Number(process.hrtime.bigint() - started) / 1e6, timestampUtc: new Date().toISOString() };
      const receipt = { ...receiptBody, receiptHash: sha256(receiptBody) };
      this.audit(receipt);
      if (this.memory) this.memory.appendEvent({ type: 'specialist-action', ...receipt });
    }
  }
  halt(reason = 'operator-kill-switch') {
    const started = process.hrtime.bigint(); this.killSwitch = true;
    const receipt = { type: 'kill-switch', reason, timestampUtc: new Date().toISOString(), elapsedMs: Number(process.hrtime.bigint() - started) / 1e6 };
    this.audit({ ...receipt, receiptHash: sha256(receipt) });
    return { halted: true, elapsedMs: receipt.elapsedMs };
  }
  resume() { this.killSwitch = false; return { halted: false }; }
  rollback() {
    if (!this.memory) throw new Error('MIRROR_MEMORY_UNAVAILABLE');
    return this.memory.rollbackToCheckpoint();
  }
  health() { return Object.fromEntries([...this.integrations].map(([id, x]) => [id, { health: x.health, enabled: x.enabled, checkedAt: x.checkedAt }])); }
}
module.exports = { IntegrationRegistry };
