'use strict';

// Atomic coordination contract v0.1.
// Single-writer process boundary. The ledger is tamper-evident, not tamper-proof.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA = 'heavenzfire.coordination-packet.v1';
const EVENT_SCHEMA = 'heavenzfire.provenance-event.v1';
const ACTORS = new Set(['generator', 'verifier', 'adversary', 'coordinator']);
const DECISIONS = new Set(['ACCEPT', 'REJECT']);
const RESOLUTIONS = new Set(['RESOLVED', 'DISMISSED']);

function canonicalize(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('canonical data cannot contain non-finite numbers');
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new TypeError('canonical data cannot contain cycles');
    seen.add(value);
    const result = value.map(item => canonicalize(item, seen));
    seen.delete(value);
    return result;
  }
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    if (seen.has(value)) throw new TypeError('canonical data cannot contain cycles');
    seen.add(value);
    const result = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] === undefined) throw new TypeError('canonical data cannot contain undefined');
      result[key] = canonicalize(value[key], seen);
    }
    seen.delete(value);
    return result;
  }
  throw new TypeError('canonical data must contain only JSON values');
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

function sha256(value) {
  return crypto.createHash('sha256').update(typeof value === 'string' ? value : canonicalJson(value)).digest('hex');
}

function validatePacket(packet) {
  if (!packet || typeof packet !== 'object' || Array.isArray(packet)) throw new TypeError('packet must be an object');
  if (packet.schema !== SCHEMA) throw new TypeError('unsupported packet schema');
  for (const field of ['packetId', 'taskId', 'attemptId', 'kind', 'actor']) {
    if (typeof packet[field] !== 'string' || !packet[field].trim() || packet[field].length > 128) {
      throw new TypeError('packet.' + field + ' is required and bounded');
    }
  }
  if (!ACTORS.has(packet.actor)) throw new TypeError('packet.actor is not authorized');
  if (!Number.isSafeInteger(packet.logicalTick) || packet.logicalTick < 1) throw new TypeError('packet.logicalTick must be a positive safe integer');
  if (!packet.payload || typeof packet.payload !== 'object' || Array.isArray(packet.payload)) throw new TypeError('packet.payload must be an object');
  if (packet.dependencies !== undefined && (!Array.isArray(packet.dependencies) || packet.dependencies.some(x => typeof x !== 'string' || !x.trim()))) {
    throw new TypeError('packet.dependencies must be an array of task IDs');
  }
  canonicalJson(packet);
  return packet;
}

class LogicalClock {
  constructor(initialTick = 0) {
    if (!Number.isSafeInteger(initialTick) || initialTick < 0) throw new TypeError('initialTick must be a non-negative safe integer');
    this.tick = initialTick;
  }
  next() {
    if (this.tick >= Number.MAX_SAFE_INTEGER) throw new RangeError('logical clock exhausted');
    this.tick += 1;
    return this.tick;
  }
  observe(remoteTick) {
    if (!Number.isSafeInteger(remoteTick) || remoteTick < 0) throw new TypeError('remote tick must be a non-negative safe integer');
    this.tick = Math.max(this.tick, remoteTick);
    return this.tick;
  }
}

function emptyState() {
  return { tasks: {}, committedKeys: {} };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function verifyLedgerText(text) {
  const lines = text.split('\n').filter(Boolean);
  let previousHash = '0'.repeat(64);
  let lastSequence = 0;
  let lastLogicalTick = 0;
  const packetIds = [];
  let lastState = emptyState();
  for (let index = 0; index < lines.length; index += 1) {
    let event;
    try { event = JSON.parse(lines[index]); } catch { throw new Error('ledger contains malformed JSON at line ' + (index + 1)); }
    if (event.schema !== EVENT_SCHEMA || event.previousHash !== previousHash || event.sequence !== lastSequence + 1 || !Number.isSafeInteger(event.logicalTick) || event.logicalTick <= lastLogicalTick) {
      throw new Error('ledger chain or sequence invalid at line ' + (index + 1));
    }
    const { hash, ...body } = event;
    if (sha256(body) !== hash) throw new Error('ledger event hash mismatch at line ' + (index + 1));
    if (!event.state || typeof event.state !== 'object') throw new Error('ledger state snapshot missing at line ' + (index + 1));
    previousHash = hash;
    lastSequence = event.sequence;
    lastLogicalTick = event.logicalTick;
    packetIds.push(event.packetId);
    lastState = event.state;
  }
  return { valid: true, eventCount: lastSequence, lastLogicalTick, packetIds, headHash: previousHash, state: clone(lastState) };
}

class CoordinationKernel {
  constructor(options = {}) {
    if (typeof options.ledgerPath !== 'string' || !options.ledgerPath.trim()) throw new TypeError('ledgerPath is required');
    this.ledgerPath = path.resolve(options.ledgerPath);
    fs.mkdirSync(path.dirname(this.ledgerPath), { recursive: true });
    if (typeof options.authorizePacket !== 'function') throw new TypeError('authorizePacket callback is required; actor labels are not authentication');
    this.authorizePacket = options.authorizePacket;
    this.authorizedPrincipalId = null;
    this.clock = new LogicalClock(options.initialTick || 0);
    this.sequence = 0;
    this.headHash = '0'.repeat(64);
    this.state = emptyState();
    if (fs.existsSync(this.ledgerPath)) {
      const verified = verifyLedgerText(fs.readFileSync(this.ledgerPath, 'utf8'));
      this.sequence = verified.eventCount;
      this.headHash = verified.headHash;
      this.state = verified.state;
      this.clock.observe(verified.lastLogicalTick);
      this.packetIds = new Set(verified.packetIds);
    } else {
      this.packetIds = new Set();
    }
    this.writerBusy = false;
  }

  _packet(packet, kind, actor) {
    validatePacket(packet);
    if (packet.kind !== kind || packet.actor !== actor) throw new Error('packet kind/actor mismatch');
    if (this.packetIds.has(packet.packetId)) throw new Error('duplicate packetId');
    if (packet.logicalTick <= this.clock.tick) throw new Error('stale logical tick');
    const authorization = this.authorizePacket(packet);
    if (!authorization || typeof authorization.principalId !== 'string' || !authorization.principalId.trim() || authorization.principalId.length > 256) {
      throw new Error('packet authentication failed closed');
    }
    this.authorizedPrincipalId = authorization.principalId;
    return packet;
  }

  _task(taskId, attemptId) {
    const task = this.state.tasks[taskId];
    if (!task || !task.attempts[attemptId]) throw new Error('unknown task attempt');
    return task.attempts[attemptId];
  }

  _append(type, packet, detail, nextState) {
    if (this.writerBusy) throw new Error('concurrent ledger writer rejected');
    this.writerBusy = true;
    try {
      const body = {
        schema: EVENT_SCHEMA,
        sequence: this.sequence + 1,
        logicalTick: packet.logicalTick,
        eventId: crypto.randomUUID(),
        type,
        packetId: packet.packetId,
        taskId: packet.taskId,
        attemptId: packet.attemptId,
        actor: packet.actor,
        principalId: this.authorizedPrincipalId,
        detail: canonicalize(detail),
        previousHash: this.headHash,
        state: clone(nextState)
      };
      const event = { ...body, hash: sha256(body) };
      const line = Buffer.from(canonicalJson(event) + '\n', 'utf8');
      const fd = fs.openSync(this.ledgerPath, 'a', 0o600);
      try {
        let offset = 0;
        while (offset < line.length) offset += fs.writeSync(fd, line, offset, line.length - offset);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      this.sequence = event.sequence;
      this.clock.observe(packet.logicalTick);
      this.packetIds.add(packet.packetId);
      this.headHash = event.hash;
      this.state = clone(nextState);
      return event;
    } finally {
      this.writerBusy = false;
    }
  }

  propose(packet) {
    this._packet(packet, 'PROPOSAL', 'generator');
    const existing = this.state.tasks[packet.taskId];
    const dependencies = [...new Set(packet.dependencies || (existing ? existing.dependencies : []))].sort();
    if (existing && (existing.currentAttemptId !== packet.attemptId || !existing.attempts[packet.attemptId] || existing.attempts[packet.attemptId].status !== 'CREATED')) {
      throw new Error('task already exists; recovery must create the current CREATED attempt first');
    }
    const next = clone(this.state);
    if (!existing) next.tasks[packet.taskId] = { dependencies, attempts: {}, currentAttemptId: packet.attemptId };
    next.tasks[packet.taskId].attempts[packet.attemptId] = {
      status: 'PROPOSED',
      proposalHash: sha256(packet.payload),
      evidenceHash: null,
      challenge: null,
      commitId: null,
      ...(existing && existing.attempts[packet.attemptId].recoveredFrom ? { recoveredFrom: existing.attempts[packet.attemptId].recoveredFrom } : {})
    };
    return this._append('PROPOSED', packet, { proposalHash: next.tasks[packet.taskId].attempts[packet.attemptId].proposalHash, dependencies }, next);
  }

  attest(packet) {
    this._packet(packet, 'ATTESTATION', 'verifier');
    const attempt = this._task(packet.taskId, packet.attemptId);
    if (attempt.status !== 'PROPOSED' && attempt.status !== 'CHALLENGED') throw new Error('attempt is not awaiting verification');
    if (!DECISIONS.has(packet.payload.decision)) throw new Error('attestation decision must be ACCEPT or REJECT');
    if (packet.payload.evidenceHash !== attempt.proposalHash) throw new Error('verifier evidence does not bind to the proposed payload');
    if (attempt.challenge && attempt.challenge.status === 'UNRESOLVED') throw new Error('unresolved adversarial challenge blocks attestation');
    const next = clone(this.state);
    const target = next.tasks[packet.taskId].attempts[packet.attemptId];
    target.evidenceHash = packet.payload.evidenceHash;
    target.status = packet.payload.decision === 'ACCEPT' ? 'VERIFIED' : 'FAILED';
    return this._append('ATTESTED_' + packet.payload.decision, packet, { evidenceHash: packet.payload.evidenceHash }, next);
  }

  challenge(packet) {
    this._packet(packet, 'CHALLENGE', 'adversary');
    const attempt = this._task(packet.taskId, packet.attemptId);
    if (!['PROPOSED', 'VERIFIED'].includes(attempt.status)) throw new Error('attempt cannot be challenged in its current state');
    if (typeof packet.payload.finding !== 'string' || !packet.payload.finding.trim() || packet.payload.finding.length > 2000) throw new Error('challenge finding is required and bounded');
    const next = clone(this.state);
    const target = next.tasks[packet.taskId].attempts[packet.attemptId];
    target.status = 'CHALLENGED';
    target.challenge = { findingId: packet.payload.findingId || packet.packetId, finding: packet.payload.finding, status: 'UNRESOLVED' };
    return this._append('CHALLENGED', packet, { findingId: target.challenge.findingId }, next);
  }

  resolveChallenge(packet) {
    this._packet(packet, 'CHALLENGE_RESOLUTION', 'verifier');
    const attempt = this._task(packet.taskId, packet.attemptId);
    if (attempt.status !== 'CHALLENGED' || !attempt.challenge || attempt.challenge.status !== 'UNRESOLVED') throw new Error('no unresolved challenge exists');
    if (packet.payload.findingId !== attempt.challenge.findingId || !RESOLUTIONS.has(packet.payload.resolution)) throw new Error('challenge resolution does not match the active finding');
    if (typeof packet.payload.evidenceHash !== 'string' || !/^[a-f0-9]{64}$/.test(packet.payload.evidenceHash)) throw new Error('challenge resolution requires a SHA-256 evidence hash');
    const next = clone(this.state);
    const target = next.tasks[packet.taskId].attempts[packet.attemptId];
    target.challenge = { ...target.challenge, status: packet.payload.resolution, resolutionEvidenceHash: packet.payload.evidenceHash };
    target.status = packet.payload.resolution === 'RESOLVED' ? 'PROPOSED' : 'FAILED';
    return this._append('CHALLENGE_' + packet.payload.resolution, packet, { findingId: packet.payload.findingId, evidenceHash: packet.payload.evidenceHash }, next);
  }

  commit(packet) {
    this._packet(packet, 'COMMIT', 'coordinator');
    const attempt = this._task(packet.taskId, packet.attemptId);
    if (attempt.status !== 'VERIFIED') throw new Error('commit requires independent VERIFIED state');
    const task = this.state.tasks[packet.taskId];
    for (const dependency of task.dependencies) {
      if (!this.state.tasks[dependency] || this.state.tasks[dependency].attempts[this.state.tasks[dependency].currentAttemptId]?.status !== 'COMMITTED') {
        throw new Error('commit blocked by uncommitted dependency: ' + dependency);
      }
    }
    const idempotencyKey = packet.payload.idempotencyKey;
    if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim() || idempotencyKey.length > 256) throw new Error('commit requires a bounded idempotencyKey');
    if (this.state.committedKeys[idempotencyKey]) throw new Error('duplicate external side-effect idempotency key');
    const next = clone(this.state);
    next.tasks[packet.taskId].attempts[packet.attemptId].status = 'COMMITTED';
    next.tasks[packet.taskId].attempts[packet.attemptId].commitId = packet.packetId;
    next.committedKeys[idempotencyKey] = { taskId: packet.taskId, attemptId: packet.attemptId, commitPacketId: packet.packetId };
    return this._append('COMMITTED', packet, { idempotencyKey, evidenceHash: attempt.evidenceHash }, next);
  }

  recover(packet) {
    this._packet(packet, 'RECOVER', 'coordinator');
    const task = this.state.tasks[packet.taskId];
    if (!task) throw new Error('cannot recover an unknown task');
    if (task.attempts[packet.attemptId]) throw new Error('recovery requires a new attemptId');
    const previous = task.attempts[task.currentAttemptId];
    if (!['FAILED', 'INTERRUPTED'].includes(previous.status)) throw new Error('only failed or interrupted attempts are recoverable');
    if (typeof packet.payload.fromAttemptId !== 'string' || packet.payload.fromAttemptId !== task.currentAttemptId) throw new Error('recovery must name the current prior attempt');
    const next = clone(this.state);
    next.tasks[packet.taskId].attempts[packet.attemptId] = {
      status: 'CREATED',
      proposalHash: null,
      evidenceHash: null,
      challenge: null,
      commitId: null,
      recoveredFrom: packet.payload.fromAttemptId
    };
    next.tasks[packet.taskId].currentAttemptId = packet.attemptId;
    return this._append('RECOVERED', packet, { fromAttemptId: packet.payload.fromAttemptId, newAttemptId: packet.attemptId }, next);
  }

  interrupt(packet) {
    this._packet(packet, 'INTERRUPT', 'coordinator');
    const attempt = this._task(packet.taskId, packet.attemptId);
    if (!['PROPOSED', 'CHALLENGED'].includes(attempt.status)) throw new Error('only an in-flight attempt can be interrupted');
    const next = clone(this.state);
    next.tasks[packet.taskId].attempts[packet.attemptId].status = 'INTERRUPTED';
    return this._append('INTERRUPTED', packet, { reason: String(packet.payload.reason || 'unspecified').slice(0, 500) }, next);
  }

  snapshot() {
    return { sequence: this.sequence, headHash: this.headHash, state: clone(this.state) };
  }

  verify() {
    return verifyLedgerText(fs.readFileSync(this.ledgerPath, 'utf8'));
  }
}

function createPacket({ packetId, taskId, attemptId, kind, actor, logicalTick, payload, dependencies }) {
  return validatePacket({
    schema: SCHEMA, packetId, taskId, attemptId, kind, actor, logicalTick, payload,
    ...(dependencies === undefined ? {} : { dependencies })
  });
}

module.exports = {
  SCHEMA,
  EVENT_SCHEMA,
  LogicalClock,
  CoordinationKernel,
  canonicalJson,
  sha256,
  validatePacket,
  verifyLedgerText,
  createPacket
};
