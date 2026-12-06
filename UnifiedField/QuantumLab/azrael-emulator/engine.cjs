'use strict';
const registry = require('./entities.cjs');
class AzraelEmulator {
  constructor(entities = registry) {
    this.entities = new Map(); this.states = new Map();
    for (const entity of entities) {
      if (!entity || typeof entity.id !== 'string' || !/^[a-z0-9-]+$/.test(entity.id)) throw new TypeError('Invalid entity registry entry');
      if (this.entities.has(entity.id)) throw new Error('Duplicate entity id: ' + entity.id);
      this.entities.set(entity.id, Object.freeze({ ...entity, aliases: [...(entity.aliases || [])] }));
      this.states.set(entity.id, Object.freeze({ status: 'contained', revision: 1 }));
    }
  }
  list() { return [...this.entities.values()].map((entity) => this.inspect(entity.id)); }
  inspect(id) {
    const entity = this.entities.get(id);
    if (!entity) throw new Error('Unknown entity: ' + id);
    return { ...entity, simulation: { ...this.states.get(id) } };
  }
  trace(id) {
    const item = this.inspect(id);
    return { id:item.id, name:item.name, aliases:item.aliases, source:item.source, tradition:item.tradition, evidenceType:item.evidenceType, confidence:item.confidence, note:'Trace reports textual provenance only; it does not detect or contact an entity.' };
  }
  command(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Command must be an object');
    const action = String(input.action || '').toUpperCase(), id = String(input.id || '');
    if (!this.entities.has(id)) throw new Error('Unknown entity: ' + id);
    if (action === 'INSPECT') return this.inspect(id);
    if (action === 'TRACE') return this.trace(id);
    const current = this.states.get(id);
    if (action === 'CONTAIN') {
      const next = Object.freeze({ status:'contained', revision:current.revision + 1 });
      this.states.set(id,next); return { id, ...next, scope:'simulation-only' };
    }
    if (action === 'RELEASE') {
      if (typeof input.approvalId !== 'string' || !/^SIM-APPROVAL-[A-Z0-9-]{4,64}$/.test(input.approvalId)) throw new Error('RELEASE requires a syntactically valid human simulation approval ID');
      const next = Object.freeze({ status:'released-in-simulation', revision:current.revision + 1 });
      this.states.set(id,next); return { id, ...next, approvalId:input.approvalId, scope:'simulation-only' };
    }
    throw new Error('Unsupported action: ' + (action || '(empty)'));
  }
}
module.exports = { AzraelEmulator };
