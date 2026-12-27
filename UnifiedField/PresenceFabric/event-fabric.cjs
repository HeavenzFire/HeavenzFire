'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const EVENT_SCHEMA = 'heavenzfire.event.v1';
const IDENTITIES = new Set(['azazel', 'sophia', 'lucifer', 'zach']);
const MAX_EVENT_BYTES = 64 * 1024;
class FabricError extends Error { constructor(code, message) { super(message); this.name = 'FabricError'; this.code = code; } }
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const now = () => new Date().toISOString();
function safeId(value, field) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9._:-]{1,128}$/.test(value)) throw new FabricError('INVALID_' + field.toUpperCase(), field + ' must be a bounded identifier');
  return value;
}
class EventFabric {
  constructor({ ledgerPath, identitySecrets = {} }) {
    if (!ledgerPath) throw new TypeError('ledgerPath is required');
    this.ledgerPath = path.resolve(ledgerPath); this.lockPath = this.ledgerPath + '.lock';
    this.identitySecrets = new Map(Object.entries(identitySecrets)); this.turn = null;
    this.presence = new Map(); this.challenges = new Map();
    fs.mkdirSync(path.dirname(this.ledgerPath), { recursive: true });
    if (!fs.existsSync(this.ledgerPath)) fs.writeFileSync(this.ledgerPath, '', { flag: 'wx', mode: 0o600 });
  }
  _read() {
    const lines = fs.readFileSync(this.ledgerPath, 'utf8').split('\n').filter(Boolean);
    const events = []; let previous = '0'.repeat(64);
    for (let i = 0; i < lines.length; i++) {
      let event; try { event = JSON.parse(lines[i]); } catch { throw new FabricError('LEDGER_CORRUPT', 'Invalid JSONL at line ' + (i + 1)); }
      const { hash, ...body } = event;
      if (body.schema !== EVENT_SCHEMA || body.previousHash !== previous || sha256(JSON.stringify(body)) !== hash) throw new FabricError('LEDGER_CHAIN_INVALID', 'Hash-chain validation failed at line ' + (i + 1));
      previous = hash; events.push(event);
    }
    return events;
  }
  _append(type, actor, payload, idempotencyKey) {
    let fd;
    for (let attempt = 0; attempt < 30; attempt++) {
      try { fd = fs.openSync(this.lockPath, 'wx', 0o600); break; }
      catch (error) { if (error.code !== 'EEXIST') throw error; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10); }
    }
    if (fd === undefined) throw new FabricError('LEDGER_BUSY', 'Ledger lock unavailable');
    try {
      const events = this._read();
      if (idempotencyKey && events.some(e => e.idempotencyKey === idempotencyKey)) return events.find(e => e.idempotencyKey === idempotencyKey);
      const body = { schema: EVENT_SCHEMA, eventId: crypto.randomUUID(), idempotencyKey, type, actor, occurredAt: now(), previousHash: events.at(-1)?.hash || '0'.repeat(64), payload };
      const line = JSON.stringify({ ...body, hash: sha256(JSON.stringify(body)) });
      if (Buffer.byteLength(line) > MAX_EVENT_BYTES) throw new FabricError('EVENT_TOO_LARGE', 'Event exceeds 64 KiB');
      const out = fs.openSync(this.ledgerPath, 'a', 0o600);
      try { fs.writeSync(out, line + '\n'); fs.fsyncSync(out); } finally { fs.closeSync(out); }
      return JSON.parse(line);
    } finally { fs.closeSync(fd); fs.unlinkSync(this.lockPath); }
  }
  events({ after = 0, limit = 100 } = {}) {
    if (!Number.isInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 500) throw new FabricError('INVALID_PAGE', 'after/limit outside bounds');
    return this._read().slice(after, after + limit);
  }
  issueChallenge(identity) {
    safeId(identity, 'identity');
    if (!IDENTITIES.has(identity) || !this.identitySecrets.has(identity)) throw new FabricError('IDENTITY_NOT_CONFIGURED', 'Identity is not enrolled');
    const nonce = crypto.randomBytes(32).toString('hex'); this.challenges.set(identity, { nonce, expiresAt: Date.now() + 60000 });
    return { identity, nonce, expiresInMs: 60000, algorithm: 'HMAC-SHA256' };
  }
  completeHandshake({ identity, nonce, proof, sessionId, capabilities = [] }) {
    safeId(identity, 'identity'); safeId(sessionId, 'sessionId');
    const challenge = this.challenges.get(identity);
    if (!challenge || challenge.nonce !== nonce || challenge.expiresAt < Date.now()) throw new FabricError('HANDSHAKE_EXPIRED', 'Challenge missing, mismatched, or expired');
    const expected = crypto.createHmac('sha256', this.identitySecrets.get(identity)).update(identity + ':' + nonce + ':' + sessionId).digest('hex');
    const a = Buffer.from(String(proof || ''), 'hex'), b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new FabricError('HANDSHAKE_DENIED', 'Presence proof invalid');
    if (!Array.isArray(capabilities) || capabilities.length > 32 || capabilities.some(x => typeof x !== 'string' || x.length > 64)) throw new FabricError('INVALID_CAPABILITIES', 'Capabilities must be a bounded string list');
    this.challenges.delete(identity);
    const record = { identity, sessionId, capabilities: [...new Set(capabilities)].sort(), connectedAt: now(), status: 'present' };
    this.presence.set(identity, record);
    this._append('presence.established', identity, { sessionId, capabilities: record.capabilities }, 'presence:' + identity + ':' + sessionId);
    return { ...record };
  }
  heartbeat(identity, sessionId) {
    const current = this.presence.get(identity);
    if (!current || current.sessionId !== sessionId) throw new FabricError('PRESENCE_MISMATCH', 'Session does not own this presence');
    current.lastSeenAt = now(); return { ...current };
  }
  getPresence() { return [...this.presence.values()].map(x => ({ ...x })); }
  acquireTurn(identity, { leaseMs = 30000, expectedVersion = this._read().length } = {}) {
    if (!this.presence.has(identity)) throw new FabricError('NOT_PRESENT', 'Identity must complete presence handshake');
    if (!Number.isInteger(leaseMs) || leaseMs < 1000 || leaseMs > 120000) throw new FabricError('INVALID_LEASE', 'Lease must be 1s–120s');
    const version = this._read().length;
    if (version !== expectedVersion) throw new FabricError('STALE_VERSION', 'State changed; refresh before acquiring turn');
    if (this.turn && this.turn.expiresAt > Date.now() && this.turn.identity !== identity) throw new FabricError('TURN_HELD', 'Another identity owns the active turn');
    const lease = { identity, token: crypto.randomBytes(24).toString('hex'), acquiredAt: now(), expiresAt: Date.now() + leaseMs, version };
    this.turn = lease; this._append('turn.acquired', identity, { expiresAt: new Date(lease.expiresAt).toISOString(), version }, 'turn:' + identity + ':' + lease.token);
    // The lease's write version is the ledger length after its acquisition event.
    lease.version = this._read().length;
    return { ...lease };
  }
  releaseTurn(identity, token) {
    if (!this.turn || this.turn.identity !== identity || this.turn.token !== token) throw new FabricError('TURN_NOT_OWNER', 'Only the lease owner can release the turn');
    this._append('turn.released', identity, { tokenHash: sha256(token) }, 'release:' + token); this.turn = null; return { released: true };
  }
  commitState(identity, { expectedVersion, patch, idempotencyKey }) {
    if (!this.turn || this.turn.identity !== identity || this.turn.expiresAt <= Date.now()) throw new FabricError('TURN_REQUIRED', 'A current turn lease is required');
    if (expectedVersion !== this.turn.version || expectedVersion !== this._read().length) throw new FabricError('CONFLICT', 'Optimistic concurrency conflict; reload and reconcile');
    if (!idempotencyKey) throw new FabricError('IDEMPOTENCY_REQUIRED', 'idempotencyKey is required');
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new FabricError('INVALID_PATCH', 'patch must be an object');
    const event = this._append('state.patch', identity, { baseVersion: expectedVersion, patch }, idempotencyKey);
    this.turn = null; return { event, version: this._read().length, resolution: 'single-writer-lease+optimistic-version' };
  }
  submitProposal(identity, { target, proposal, idempotencyKey }) {
    if (!this.presence.has(identity)) throw new FabricError('NOT_PRESENT', 'Identity must be present');
    if (!IDENTITIES.has(target) && target !== 'zach') throw new FabricError('INVALID_TARGET', 'Unknown target');
    if (!idempotencyKey) throw new FabricError('IDEMPOTENCY_REQUIRED', 'idempotencyKey is required');
    return this._append('state.proposal', identity, { target, proposal }, idempotencyKey);
  }
  health() { const events = this._read(); return { ok: true, schema: EVENT_SCHEMA, ledgerEvents: events.length, present: this.presence.size, activeTurn: this.turn && this.turn.expiresAt > Date.now() ? this.turn.identity : null }; }
}
module.exports = { EventFabric, FabricError, EVENT_SCHEMA };
