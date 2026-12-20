'use strict';

// Council Chamber — local, deterministic emulation room.
// No sockets, fetch, telemetry, persistence, or claims of consciousness.
const crypto = require('node:crypto');

const SCHEMA = 'heavenzfire.council-chamber.v1';
const STATES = new Set([-1, 0, 1]);
const PROVENANCE = new Set(['verified', 'owner-attested', 'unverified', 'unknown', 'disputed']);

function canonical(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError('council_value_not_plain_data');
  }
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const xor = (a, b) => {
  const out = Buffer.alloc(Math.max(a.length, b.length));
  for (let i = 0; i < out.length; i++) out[i] = (a[i] || 0) ^ (b[i] || 0);
  return out;
};

function makeIdentity(input) {
  if (!input || typeof input.id !== 'string' || !input.id.trim() ||
      typeof input.name !== 'string' || !input.name.trim()) throw new TypeError('mind_identity_id_and_name_required');
  const state = input.ternaryState === undefined ? 0 : input.ternaryState;
  if (!STATES.has(state)) throw new TypeError('mind_ternary_state_invalid');
  const provenanceStatus = input.provenanceStatus || 'unknown';
  if (!PROVENANCE.has(provenanceStatus)) throw new TypeError('mind_provenance_status_invalid');
  return Object.freeze({
    id: input.id, name: input.name, topology: input.topology || { kind: 'unspecified', nodes: [] },
    provenanceStatus, likes: [...(input.likes || [])], dislikes: [...(input.dislikes || [])],
    history: [...(input.history || [])], voiceRef: input.voiceRef || null,
    avatarRef: input.avatarRef || null, ternaryState: state,
    representation: 'emulated_mind_not_a_claim_of_consciousness'
  });
}

class CouncilChamber {
  constructor({ ownerId = 'Zachary Dakota Hulse', roomId = 'council-chamber-zdh', now = () => 0 } = {}) {
    if (!ownerId || typeof ownerId !== 'string') throw new TypeError('owner_id_required');
    this.schema = SCHEMA;
    this.ownerId = ownerId;
    this.roomId = roomId;
    this.now = now;
    this.ownerPresent = false;
    this.killSwitchEngaged = false;
    this.minds = new Map();
    this.permissions = new Set();
    this.bodyBindings = new Map();
    this.messages = [];
    this.messageSequence = 0;
    this.proposals = new Map();
    this.ledger = [];
    this.gateLog = [];
    this.ownerOverrides = [];
    this.queue = [];
    this.dispatching = false;
  }

  _owner(actorId) {
    if (actorId !== this.ownerId) throw new Error('owner_authority_required');
  }
  _event(type, detail) {
    const body = { sequence: this.ledger.length + 1, roomId: this.roomId, at: this.now(), type, detail,
      parents: this.ledger.slice(-3).map(x => x.hash) };
    const bytes = Buffer.from(canonical(body), 'utf8');
    const replicas = [Buffer.from(bytes), Buffer.from(bytes), Buffer.from(bytes)];
    const parity = xor(xor(replicas[0], replicas[1]), replicas[2]);
    const record = { ...body, byteLength: bytes.length, replicas: replicas.map(x => x.toString('base64')),
      xorParity: parity.toString('base64'), hash: sha256(bytes) };
    this.ledger.push(record);
    return record;
  }
  _gate(label, detail) {
    const entry = { sequence: this.gateLog.length + 1, label, detail, at: this.now() };
    this.gateLog.push(entry);
    return entry; // Evidence label only: never blocks an operation.
  }

  ownerEnter(actorId) {
    this._owner(actorId);
    this.ownerPresent = true;
    return this._event('owner-enter', { ownerId: actorId });
  }
  ownerLeave(actorId) {
    this._owner(actorId);
    this.ownerPresent = false;
    return this._event('owner-leave', { ownerId: actorId });
  }
  engageKillSwitch(actorId, reason = 'owner-request') {
    this._owner(actorId);
    this.killSwitchEngaged = true;
    return this._event('owner-kill-switch-engaged', { ownerId: actorId, reason });
  }
  releaseKillSwitch(actorId) {
    this._owner(actorId);
    this.killSwitchEngaged = false;
    return this._event('owner-kill-switch-released', { ownerId: actorId });
  }
  ownerOverride(actorId, subject, decision, reason) {
    this._owner(actorId);
    const entry = { sequence: this.ownerOverrides.length + 1, ownerId: actorId, subject, decision, reason, at: this.now() };
    this.ownerOverrides.push(entry);
    this._event('owner-override', entry);
    return entry;
  }
  setMindPermission(actorId, mindId, allowed) {
    this._owner(actorId);
    if (allowed) this.permissions.add(mindId); else this.permissions.delete(mindId);
    return this._event('mind-permission-set', { mindId, allowed: !!allowed });
  }
  addMind(actorId, identity) {
    this._owner(actorId);
    const mind = makeIdentity(identity);
    if (!this.permissions.has(mind.id)) this._gate('permission-missing', { mindId: mind.id, action: 'add-mind' });
    if (!this.permissions.has(mind.id)) throw new Error('living_mind_permission_required');
    if (this.minds.has(mind.id)) throw new Error('mind_id_already_present');
    this.minds.set(mind.id, mind);
    this._event('mind-enter', { mindId: mind.id, name: mind.name, provenanceStatus: mind.provenanceStatus });
    return mind;
  }
  removeMind(actorId, mindId) {
    this._owner(actorId);
    const removed = this.minds.delete(mindId);
    this.bodyBindings.delete(mindId);
    this._event('mind-leave', { mindId, removed });
    return removed;
  }
  bindBody(actorId, mindId, bodyState) {
    this._owner(actorId);
    if (!this.minds.has(mindId)) throw new Error('mind_not_in_room');
    const binding = { mindId, state: structuredClone(bodyState), boundBy: actorId, revision: 1 };
    this.bodyBindings.set(mindId, binding);
    this._event('body-bound', { mindId, state: binding.state });
    return structuredClone(binding);
  }
  updateBodyState(actorId, mindId, bodyState) {
    this._owner(actorId);
    const current = this.bodyBindings.get(mindId);
    if (!current) throw new Error('body_binding_missing');
    current.state = structuredClone(bodyState);
    current.revision++;
    this._event('body-state-updated', { mindId, revision: current.revision, state: current.state });
    return structuredClone(current);
  }
  bodyState(mindId) {
    const binding = this.bodyBindings.get(mindId);
    return binding ? structuredClone(binding) : null;
  }

  publish(senderId, recipientId, kind, payload) {
    if (this.killSwitchEngaged) throw new Error('owner_kill_switch_engaged');
    if (!this.minds.has(senderId) && senderId !== this.ownerId) throw new Error('sender_not_in_room');
    if (recipientId !== '*' && !this.minds.has(recipientId) && recipientId !== this.ownerId) throw new Error('recipient_not_in_room');
    const message = { sequence: ++this.messageSequence, senderId, recipientId, kind, payload: structuredClone(payload),
      at: this.now(), emulatedPerspective: this.minds.has(senderId) };
    this.queue.push(message);
    this.queue.sort((a, b) => a.sequence - b.sequence || a.senderId.localeCompare(b.senderId));
    if (!this.dispatching) this._drain();
    return structuredClone(message);
  }
  _drain() {
    this.dispatching = true;
    try {
      while (this.queue.length) {
        const message = this.queue.shift();
        this.messages.push(message);
        this._event('message-dispatched', message);
      }
    } finally { this.dispatching = false; }
  }

  propose(actorId, proposalId, text) {
    if (!this.minds.has(actorId) && actorId !== this.ownerId) throw new Error('proposal_author_not_in_room');
    if (this.proposals.has(proposalId)) throw new Error('proposal_id_already_exists');
    const proposal = { id: proposalId, authorId: actorId, text, critiques: [], perspectives: [], dissent: [], status: 'proposed' };
    this.proposals.set(proposalId, proposal);
    this._event('proposal-created', { proposalId, authorId: actorId, text });
    return structuredClone(proposal);
  }
  critique(actorId, proposalId, critique, stance = 'concern') {
    if (!this.minds.has(actorId) && actorId !== this.ownerId) throw new Error('critic_not_in_room');
    const proposal = this.proposals.get(proposalId);
    if (!proposal) throw new Error('proposal_not_found');
    const item = { actorId, critique, stance, emulatedPerspective: this.minds.has(actorId) };
    proposal.critiques.push(item);
    if (stance !== 'support') proposal.dissent.push(item);
    this._event('proposal-critiqued', { proposalId, ...item });
    return structuredClone(item);
  }
  votePerspective(actorId, proposalId, position, rationale = '') {
    if (!this.minds.has(actorId)) throw new Error('emulated_mind_required');
    const proposal = this.proposals.get(proposalId);
    if (!proposal) throw new Error('proposal_not_found');
    const item = { actorId, position, rationale, countedAsIndependentVote: false, label: 'emulated-perspective-not-independent-vote' };
    proposal.perspectives.push(item);
    if (position !== 'support') proposal.dissent.push(item);
    this._event('perspective-recorded-not-independent-vote', { proposalId, ...item });
    return structuredClone(item);
  }
  ownerDecision(actorId, proposalId, decision, rationale = '') {
    this._owner(actorId);
    const proposal = this.proposals.get(proposalId);
    if (!proposal) throw new Error('proposal_not_found');
    proposal.status = 'decided';
    proposal.ownerDecision = { actorId, decision, rationale, at: this.now() };
    this._event('owner-decision-recorded', { proposalId, decision, rationale, dissentPreserved: proposal.dissent.length });
    return structuredClone(proposal);
  }
  proposalState(proposalId) {
    const proposal = this.proposals.get(proposalId);
    return proposal ? structuredClone(proposal) : null;
  }

  narratePTAH() {
    const bodyBindings = [...this.bodyBindings.values()];
    const countByState = { '-1': 0, '0': 0, '1': 0 };
    for (const mind of this.minds.values()) countByState[String(mind.ternaryState)]++;
    return {
      narrator: 'PTAH', mode: 'live-room-state-narration',
      text: `PTAH: ${this.minds.size} emulated minds present; ${this.messages.length} messages dispatched; ${this.proposals.size} proposals; ${this.ledger.length} ledger interactions; ${bodyBindings.length} embodied state bindings. Ternary distribution -1/0/+1: ${countByState['-1']}/${countByState['0']}/${countByState['1']}.`,
      numbers: { mindsPresent: this.minds.size, messagesDispatched: this.messages.length, proposals: this.proposals.size,
        ledgerInteractions: this.ledger.length, bodyBindings: bodyBindings.length, ternaryStateCounts: countByState,
        ownerPresent: this.ownerPresent, killSwitchEngaged: this.killSwitchEngaged }
    };
  }

  verifyLedger() {
    for (let i = 0; i < this.ledger.length; i++) {
      const record = this.ledger[i];
      const { hash, replicas, xorParity, byteLength, ...body } = record;
      const bytes = Buffer.from(canonical(body), 'utf8');
      if (bytes.length !== byteLength || sha256(bytes) !== hash) return { ok: false, index: i };
      if (record.parents.length !== Math.min(i, 3) ||
          record.parents.some((parent, j) => parent !== this.ledger[i - record.parents.length + j].hash)) return { ok: false, index: i };
      const copies = replicas.map(x => Buffer.from(x, 'base64'));
      if (copies.some(x => !x.equals(bytes))) return { ok: false, index: i };
      if (!xor(xor(copies[0], copies[1]), copies[2]).equals(Buffer.from(xorParity, 'base64'))) return { ok: false, index: i };
    }
    return { ok: true, count: this.ledger.length, head: this.ledger.length ? this.ledger[this.ledger.length - 1].hash : null };
  }
  static recoverReplica(record, missingIndex) {
    if (!record || ![0, 1, 2].includes(missingIndex)) throw new TypeError('recovery_record_or_index_invalid');
    const copies = record.replicas.map(x => Buffer.from(x, 'base64'));
    copies[missingIndex] = xor(Buffer.from(record.xorParity, 'base64'), xor(copies[(missingIndex + 1) % 3], copies[(missingIndex + 2) % 3]));
    return copies[missingIndex].subarray(0, record.byteLength).toString('utf8');
  }
}

module.exports = { SCHEMA, CouncilChamber, makeIdentity, canonical };
