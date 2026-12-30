'use strict';
const crypto = require('node:crypto');
const { TransactionalStore } = require('./transactional-store.cjs');
const { canonicalJson, sha256 } = require('../NativeCore/canonical.cjs');
const { encryptPrivateKey, unlockPrivateKey } = require('./slices-a-d.cjs');

const STATES = Object.freeze(['ACTIVE', 'ROTATING', 'RETIRED', 'REVOKED']);
const idFor = pem => crypto.createHash('sha256').update(crypto.createPublicKey(pem).export({ type: 'spki', format: 'der' })).digest('hex');
const clone = value => JSON.parse(JSON.stringify(value));

class KeyLifecycle {
  constructor({ store, storePath, authorityPublicKeyPem, auditLedger = null, clock = Date.now, overlapMs = 30000 } = {}) {
    if (!authorityPublicKeyPem) throw new TypeError('AUTHORITY_PUBLIC_KEY_REQUIRED');
    this.authority = crypto.createPublicKey(authorityPublicKeyPem);
    if (this.authority.asymmetricKeyType !== 'ed25519') throw new TypeError('AUTHORITY_MUST_BE_ED25519');
    this.authorityKeyId = idFor(authorityPublicKeyPem);
    this.store = store || new TransactionalStore(storePath || require('node:path').join(process.cwd(), '.heavenzfire', 'key-lifecycle-wal'));
    if (auditLedger !== null && typeof auditLedger.append !== 'function') throw new TypeError('AUDIT_LEDGER_INVALID');
    this.auditLedger = auditLedger;
    this.clock = clock;
    this.overlapMs = overlapMs;
    this.keys = new Map();
    this.lastEventHash = '0'.repeat(64);
    this.lastSequence = 0;
    this.refresh();
  }

  _body(event) {
    const { eventHash, signature, ...body } = event;
    return body;
  }

  _verifyEvent(event, expectedSequence, previousHash) {
    if (!event || event.sequence !== expectedSequence || event.previousHash !== previousHash ||
        event.signerKeyId !== this.authorityKeyId || typeof event.signature !== 'string') return false;
    const body = this._body(event);
    if (sha256(body) !== event.eventHash) return false;
    try {
      return crypto.verify(null, Buffer.from(canonicalJson({ ...body, eventHash: event.eventHash })),
        this.authority, Buffer.from(event.signature, 'base64'));
    } catch { return false; }
  }

  _apply(event) {
    const p = event.payload || {};
    if (event.type === 'KEY_ENROLLED') {
      this.keys.set(p.keyId, { keyId: p.keyId, publicKeyPem: p.publicKeyPem, state: 'ACTIVE', activatedAt: event.at, overlapEndsAt: null, principalId: p.principalId });
    } else if (event.type === 'ROTATION_SCHEDULED') {
      const old = this.keys.get(p.oldKeyId);
      if (!old || old.state !== 'ACTIVE') throw new Error('ROTATION_SOURCE_NOT_ACTIVE');
      this.keys.set(p.newKeyId, { keyId: p.newKeyId, publicKeyPem: p.publicKeyPem, state: 'ROTATING', activatedAt: p.activateAt, overlapEndsAt: null, overlapMs: p.overlapMs, principalId: p.principalId });
      old.scheduledKeyId = p.newKeyId;
      old.scheduledAt = p.activateAt;
    } else if (event.type === 'ROTATION_ACTIVATED') {
      const old = this.keys.get(p.oldKeyId), next = this.keys.get(p.newKeyId);
      if (!old || !next || old.state !== 'ACTIVE' || next.state !== 'ROTATING') throw new Error('ROTATION_STATE_INVALID');
      old.state = 'ROTATING';
      old.overlapEndsAt = p.overlapEndsAt;
      next.state = 'ACTIVE';
      next.activatedAt = event.at;
    } else if (event.type === 'KEY_RETIRED') {
      const key = this.keys.get(p.keyId);
      if (!key || key.state === 'REVOKED') throw new Error('KEY_RETIRE_STATE_INVALID');
      key.state = 'RETIRED';
      key.retiredAt = event.at;
    } else if (event.type === 'KEY_REVOKED') {
      const key = this.keys.get(p.keyId);
      if (!key) throw new Error('KEY_REVOKE_UNKNOWN');
      key.state = 'REVOKED';
      key.revokedAt = event.at;
      key.revokeReason = p.reason;
    } else {
      throw new Error('KEY_EVENT_TYPE_INVALID');
    }
  }

  refresh() {
    const rows = this.store.entries('key-event:').map(x => x[1]).sort((a, b) => a.sequence - b.sequence);
    const rebuilt = new Map();
    const previous = this.keys;
    this.keys = rebuilt;
    let sequence = 0, previousHash = '0'.repeat(64);
    try {
      for (const event of rows) {
        sequence++;
        if (!this._verifyEvent(event, sequence, previousHash)) throw new Error('KEY_EVENT_SIGNATURE_OR_CHAIN_INVALID');
        this._apply(event);
        previousHash = event.eventHash;
      }
    } catch (error) {
      this.keys = previous;
      throw error;
    }
    this.lastSequence = sequence;
    this.lastEventHash = previousHash;
    return this;
  }

  _append(type, payload, privateKeyPem) {
    this.refresh();
    const privateKey = crypto.createPrivateKey(privateKeyPem);
    if (privateKey.asymmetricKeyType !== 'ed25519' ||
        idFor(crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' })) !== this.authorityKeyId) {
      throw new Error('ROTATION_AUTHORITY_KEY_MISMATCH');
    }
    const body = {
      version: 1, sequence: this.lastSequence + 1, type, at: new Date(this.clock()).toISOString(),
      signerKeyId: this.authorityKeyId, previousHash: this.lastEventHash, payload: clone(payload)
    };
    const eventHash = sha256(body);
    const signed = { ...body, eventHash };
    const event = { ...signed, signature: crypto.sign(null, Buffer.from(canonicalJson(signed)), privateKey).toString('base64') };
    this.store.commit([{ type: 'set', key: 'key-event:' + String(event.sequence).padStart(16, '0'), value: event }],
      { txid: 'key-event-' + event.sequence });
    this.refresh();
    if (this.auditLedger) {
      const p = event.payload || {};
      const action = ({
        KEY_ENROLLED: 'identity.key.enrolled',
        ROTATION_SCHEDULED: 'identity.key.rotation.scheduled',
        ROTATION_ACTIVATED: 'identity.key.rotation.activated',
        KEY_RETIRED: 'identity.key.retired',
        KEY_REVOKED: 'identity.key.revoked'
      })[event.type];
      this.auditLedger.append({
        actor: p.principalId || 'key-lifecycle',
        action,
        payload: { eventSequence: event.sequence, eventHash: event.eventHash, principalId: p.principalId || null, keyId: p.keyId || p.oldKeyId || null, newKeyId: p.newKeyId || null }
      });
    }
    return clone(event);
  }

  enroll(principalId, publicKeyPem, authorityPrivateKeyPem) {
    if (!principalId || typeof principalId !== 'string') throw new TypeError('PRINCIPAL_ID_REQUIRED');
    const keyId = idFor(publicKeyPem);
    if ([...this.keys.values()].some(k => k.principalId === principalId && ['ACTIVE', 'ROTATING'].includes(k.state))) throw new Error('PRINCIPAL_ALREADY_HAS_LIVE_KEY');
    if (this.keys.has(keyId)) throw new Error('KEY_ALREADY_ENROLLED');
    return this._append('KEY_ENROLLED', { principalId, keyId, publicKeyPem: crypto.createPublicKey(publicKeyPem).export({ type: 'spki', format: 'pem' }) }, authorityPrivateKeyPem);
  }

  scheduleRotation({ principalId, oldKeyId, newPublicKeyPem, activateAt, overlapMs = this.overlapMs, authorityPrivateKeyPem }) {
    const old = this.keys.get(oldKeyId), at = Date.parse(activateAt);
    if (!old || old.principalId !== principalId || old.state !== 'ACTIVE' || old.scheduledKeyId) throw new Error('ROTATION_SOURCE_NOT_ACTIVE');
    if (!Number.isFinite(at) || at <= this.clock()) throw new Error('ROTATION_SCHEDULE_INVALID');
    if (!Number.isFinite(overlapMs) || overlapMs < 0 || overlapMs > 86400000) throw new Error('ROTATION_OVERLAP_INVALID');
    const publicKeyPem = crypto.createPublicKey(newPublicKeyPem).export({ type: 'spki', format: 'pem' });
    const newKeyId = idFor(publicKeyPem);
    if (this.keys.has(newKeyId)) throw new Error('KEY_ALREADY_EXISTS');
    return this._append('ROTATION_SCHEDULED', { principalId, oldKeyId, newKeyId, publicKeyPem, activateAt: new Date(at).toISOString(), overlapMs }, authorityPrivateKeyPem);
  }

  activateDue(authorityPrivateKeyPem) {
    this.refresh();
    const now = this.clock(), scheduled = [...this.keys.values()].filter(k => k.state === 'ROTATING' && k.activatedAt && Date.parse(k.activatedAt) <= now && k.overlapEndsAt === null);
    const events = [];
    for (const next of scheduled) {
      const old = [...this.keys.values()].find(k => k.principalId === next.principalId && k.scheduledKeyId === next.keyId && k.state === 'ACTIVE');
      if (!old) throw new Error('ROTATION_SOURCE_NOT_ACTIVE');
      events.push(this._append('ROTATION_ACTIVATED', { principalId: next.principalId, oldKeyId: old.keyId, newKeyId: next.keyId, overlapEndsAt: new Date(now + (next.overlapMs ?? this.overlapMs)).toISOString() }, authorityPrivateKeyPem));
    }
    return events;
  }

  retireDue(authorityPrivateKeyPem) {
    this.refresh();
    const now = this.clock(), due = [...this.keys.values()].filter(k => k.state === 'ROTATING' && k.overlapEndsAt && Date.parse(k.overlapEndsAt) <= now);
    return due.map(k => this._append('KEY_RETIRED', { keyId: k.keyId, principalId: k.principalId }, authorityPrivateKeyPem));
  }

  emergencyRevoke(keyId, reason, authorityPrivateKeyPem) {
    if (typeof reason !== 'string' || !reason.trim()) throw new TypeError('REVOCATION_REASON_REQUIRED');
    this.refresh();
    const key = this.keys.get(keyId);
    if (!key) throw new Error('KEY_UNKNOWN');
    if (key.state === 'REVOKED') return false;
    this._append('KEY_REVOKED', { keyId, principalId: key.principalId, reason }, authorityPrivateKeyPem);
    return true;
  }

  verify({ keyId, payload, signature }) {
    this.refresh();
    const key = this.keys.get(keyId);
    if (!key || key.state === 'RETIRED' || key.state === 'REVOKED') return { valid: false, reason: key ? 'KEY_' + key.state : 'KEY_UNKNOWN' };
    if (key.state === 'ROTATING' && !key.overlapEndsAt) return { valid: false, reason: 'KEY_NOT_ACTIVE' };
    if (key.state === 'ROTATING' && this.clock() >= Date.parse(key.overlapEndsAt)) return { valid: false, reason: 'KEY_OVERLAP_EXPIRED' };
    try {
      const valid = crypto.verify(null, Buffer.from(canonicalJson(payload)), crypto.createPublicKey(key.publicKeyPem), Buffer.from(signature, 'base64'));
      return valid ? { valid: true, keyId, state: key.state } : { valid: false, reason: 'SIGNATURE_INVALID' };
    } catch { return { valid: false, reason: 'SIGNATURE_INVALID' }; }
  }

  getKey(keyId) { this.refresh(); const value = this.keys.get(keyId); return value ? clone(value) : null; }
  custodyPrivateKey(privateKeyPem, filePath, passphrase) { return encryptPrivateKey(privateKeyPem, filePath, passphrase); }
  unlockCustodiedKey(filePath, passphrase) { return unlockPrivateKey(filePath, passphrase); }
  static states() { return STATES.slice(); }
}

module.exports = { KeyLifecycle, STATES, keyId: idFor };
