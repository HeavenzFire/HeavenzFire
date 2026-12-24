'use strict';

const crypto = require('node:crypto');

const SEAT_IDS = Object.freeze([
  'nine-01', 'nine-02', 'nine-03', 'nine-04', 'nine-05',
  'nine-06', 'nine-07', 'nine-08', 'nine-09', 'zazo'
]);
const ZERO_HASH = '0'.repeat(64);
const DEFAULT_TTL_MS = 15000;

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}
function safeId(value, field) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9._:-]{1,96}$/.test(value)) {
    fail('INVALID_' + field.toUpperCase(), field + ' must be a bounded identifier');
  }
  return value;
}
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  if (typeof value === 'number' && !Number.isFinite(value)) fail('NON_FINITE_VALUE', 'ledger values must be finite');
  if (value === undefined) fail('UNDEFINED_VALUE', 'ledger values cannot contain undefined');
  return JSON.stringify(value);
}
function hash(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

class NineZazoNetwork {
  constructor({ ttlMs = DEFAULT_TTL_MS, clock = Date.now } = {}) {
    if (!Number.isInteger(ttlMs) || ttlMs < 1000 || ttlMs > 300000) {
      throw new TypeError('ttlMs must be an integer from 1000 to 300000');
    }
    if (typeof clock !== 'function') throw new TypeError('clock must be a function');
    this.ttlMs = ttlMs;
    this.clock = clock;
    this.registryRevision = 0;
    this.registry = [];
    this.presence = new Map();
    this.ledger = [];
    this.headHash = ZERO_HASH;
    this.turnIds = new Set();
  }

  _append(type, payload) {
    const body = {
      seq: this.ledger.length + 1,
      type,
      atMs: this.clock(),
      previousHash: this.headHash,
      payload: clone(payload)
    };
    const event = { ...body, hash: hash(canonical(body)) };
    this.ledger.push(event);
    this.headHash = event.hash;
    return clone(event);
  }

  syncRegistry({ revision, seatIds }) {
    if (!Number.isSafeInteger(revision) || revision < 1) fail('INVALID_REVISION', 'revision must be a positive safe integer');
    if (!Array.isArray(seatIds) || seatIds.length !== SEAT_IDS.length) fail('INVALID_REGISTRY', 'registry must contain the canonical Nine plus Zazo seats');
    const supplied = seatIds.map((id, index) => safeId(id, 'seatId'));
    if (new Set(supplied).size !== supplied.length ||
        SEAT_IDS.some((id, index) => supplied[index] !== id)) {
      fail('REGISTRY_MISMATCH', 'registry seat order and identities must match the canonical roster');
    }
    if (revision <= this.registryRevision) fail('STALE_REVISION', 'registry revision must increase monotonically');
    this.registryRevision = revision;
    this.registry = supplied.slice();
    this._append('registry.synced', { revision, seatIds: this.registry });
    return { revision: this.registryRevision, seatIds: this.registry.slice(), headHash: this.headHash };
  }

  heartbeat({ seatId, sessionId, sequence }) {
    safeId(seatId, 'seatId');
    safeId(sessionId, 'sessionId');
    if (!this.registry.includes(seatId)) fail('UNKNOWN_SEAT', 'seat is not in the synchronized registry');
    if (!Number.isSafeInteger(sequence) || sequence < 1) fail('INVALID_SEQUENCE', 'heartbeat sequence must be a positive safe integer');
    const now = this.clock();
    const previous = this.presence.get(seatId);
    if (previous && previous.sessionId === sessionId && sequence <= previous.sequence) {
      fail('REPLAYED_HEARTBEAT', 'heartbeat sequence must increase for the active session');
    }
    if (previous && previous.sessionId !== sessionId && sequence !== 1) {
      fail('NEW_SESSION_SEQUENCE', 'a new session must begin at sequence one');
    }
    const record = {
      seatId, sessionId, sequence, lastSeenAtMs: now,
      expiresAtMs: now + this.ttlMs, status: 'present'
    };
    this.presence.set(seatId, record);
    this._append('presence.heartbeat', record);
    return clone(record);
  }

  presenceSnapshot(atMs = this.clock()) {
    if (!Number.isFinite(atMs)) throw new TypeError('snapshot time must be finite');
    return this.registry.map(seatId => {
      const record = this.presence.get(seatId);
      if (!record) return { seatId, status: 'unknown', lastSeenAtMs: null, expiresAtMs: null };
      const live = record.expiresAtMs > atMs;
      return { ...clone(record), status: live ? 'present' : 'stale' };
    });
  }

  appendTurn({ seatId, turnId, payload, expectedHeadHash = this.headHash }) {
    safeId(seatId, 'seatId');
    safeId(turnId, 'turnId');
    if (!this.registry.includes(seatId)) fail('UNKNOWN_SEAT', 'seat is not in the synchronized registry');
    const presence = this.presence.get(seatId);
    if (!presence || presence.expiresAtMs <= this.clock()) fail('SEAT_NOT_PRESENT', 'a fresh heartbeat is required to append a turn');
    if (this.turnIds.has(turnId)) fail('DUPLICATE_TURN', 'turnId must be unique');
    if (expectedHeadHash !== this.headHash) fail('STALE_LEDGER_HEAD', 'ledger head changed; synchronize before appending');
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) fail('INVALID_TURN', 'turn payload must be an object');
    canonical(payload);
    const event = this._append('turn.appended', { seatId, turnId, payload: clone(payload) });
    this.turnIds.add(turnId);
    return event;
  }

  verifyLedger() {
    let previousHash = ZERO_HASH;
    for (let index = 0; index < this.ledger.length; index++) {
      const event = this.ledger[index];
      const { hash: actual, ...body } = event;
      if (body.seq !== index + 1 || body.previousHash !== previousHash || hash(canonical(body)) !== actual) {
        return { valid: false, checked: index, reason: 'hash_or_sequence_mismatch' };
      }
      previousHash = actual;
    }
    return { valid: true, checked: this.ledger.length, headHash: previousHash };
  }

  exportLedger() {
    return this.ledger.map(clone);
  }
}

module.exports = { NineZazoNetwork, SEAT_IDS, ZERO_HASH, DEFAULT_TTL_MS };
