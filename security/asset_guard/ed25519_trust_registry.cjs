'use strict';

const crypto = require('node:crypto');

const KEY_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const PRINCIPAL_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SHA256 = /^[a-f0-9]{64}$/;

function canonicalize(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('canonical_non_finite_number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype || seen.has(value)) throw new TypeError('canonical_array_invalid');
    seen.add(value);
    if (Object.getOwnPropertySymbols(value).length) throw new TypeError('canonical_symbol_key');
    const keys = Reflect.ownKeys(value).filter(k => k !== 'length');
    if (keys.length !== value.length || keys.some((k, i) => k !== String(i))) throw new TypeError('canonical_sparse_or_extended_array');
    const parts = value.map((item, i) => {
      const d = Object.getOwnPropertyDescriptor(value, String(i));
      if (!d || d.get || d.set) throw new TypeError('canonical_accessor');
      return canonicalize(d.value, seen);
    });
    seen.delete(value);
    return '[' + parts.join(',') + ']';
  }
  if (!value || typeof value !== 'object' ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) || seen.has(value)) {
    throw new TypeError('canonical_object_invalid');
  }
  seen.add(value);
  if (Object.getOwnPropertySymbols(value).length) throw new TypeError('canonical_symbol_key');
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const keys = Object.keys(value).sort();
  const parts = keys.map(key => {
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') throw new TypeError('canonical_unsafe_key');
    const d = descriptors[key];
    if (!d || d.get || d.set || d.value === undefined ||
        ['function', 'symbol', 'bigint'].includes(typeof d.value)) throw new TypeError('canonical_property_invalid');
    return JSON.stringify(key) + ':' + canonicalize(d.value, seen);
  });
  seen.delete(value);
  return '{' + parts.join(',') + '}';
}

function bytes(value) { return Buffer.from(canonicalize(value), 'utf8'); }
function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function parsePublicKey(value) {
  if (typeof value !== 'string' || value.length > 4096) throw new TypeError('public_key_malformed');
  const key = crypto.createPublicKey(value);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('public_key_not_ed25519');
  return key;
}
function signatureBytes(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(value)) return null;
  const decoded = Buffer.from(value, 'base64url');
  return decoded.length === 64 && decoded.toString('base64url') === value ? decoded : null;
}
function validTime(value) { return Number.isSafeInteger(value) && value >= 0; }

class Ed25519TrustRegistry {
  constructor({ trustedKeys, now = () => Date.now() } = {}) {
    if (!Array.isArray(trustedKeys) || trustedKeys.length === 0) throw new TypeError('explicit_trust_anchor_required');
    if (typeof now !== 'function') throw new TypeError('clock_invalid');
    this.now = now;
    this.keys = new Map();
    for (const item of trustedKeys) this.#insert(item);
  }

  #insert(item) {
    if (!item || typeof item !== 'object' ||
        typeof item.principalId !== 'string' || !PRINCIPAL_ID.test(item.principalId) ||
        typeof item.keyId !== 'string' || !KEY_ID.test(item.keyId) ||
        !validTime(item.validFrom) || !validTime(item.validUntil) || item.validUntil <= item.validFrom) {
      throw new TypeError('trust_entry_malformed');
    }
    const id = item.principalId + ':' + item.keyId;
    if (this.keys.has(id)) throw new Error('trust_entry_duplicate');
    const publicKey = parsePublicKey(item.publicKey);
    const fingerprint = sha256(publicKey.export({ type: 'spki', format: 'der' }));
    if ([...this.keys.values()].some(entry => entry.fingerprint === fingerprint)) throw new Error('public_key_already_bound');
    this.keys.set(id, {
      principalId: item.principalId,
      keyId: item.keyId,
      publicKey,
      fingerprint,
      publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
      validFrom: item.validFrom,
      validUntil: item.validUntil,
      revoked: false
    });
  }

  #lookup(principalId, keyId, now = this.now()) {
    if (typeof principalId !== 'string' || !PRINCIPAL_ID.test(principalId) ||
        typeof keyId !== 'string' || !KEY_ID.test(keyId) || !validTime(now)) return { ok: false, reason: 'key_reference_malformed' };
    const entry = this.keys.get(principalId + ':' + keyId);
    if (!entry) return { ok: false, reason: 'key_unknown' };
    if (entry.revoked) return { ok: false, reason: 'key_revoked' };
    if (now < entry.validFrom || now >= entry.validUntil) return { ok: false, reason: 'key_expired_or_not_yet_valid' };
    return { ok: true, entry };
  }

  revoke(principalId, keyId) {
    const entry = this.keys.get(principalId + ':' + keyId);
    if (!entry) return false;
    entry.revoked = true;
    return true;
  }

  rotate({ principalId, oldKeyId, newKeyId, newPublicKey, validFrom, validUntil, oldSignature, newSignature }) {
    const now = this.now();
    const old = this.#lookup(principalId, oldKeyId, now);
    if (!old.ok) return { ok: false, reason: old.reason };
    if (typeof newKeyId !== 'string' || !KEY_ID.test(newKeyId) || this.keys.has(principalId + ':' + newKeyId)) {
      return { ok: false, reason: 'rotation_new_key_id_invalid_or_exists' };
    }
    if (!validTime(validFrom) || !validTime(validUntil) || validUntil <= validFrom || validFrom < now) {
      return { ok: false, reason: 'rotation_validity_invalid' };
    }
    let next;
    try { next = parsePublicKey(newPublicKey); } catch { return { ok: false, reason: 'rotation_public_key_invalid' }; }
    const statement = {
      purpose: 'heavenzfire-ed25519-key-rotation-v1',
      principalId, oldKeyId, newKeyId,
      newPublicKey: next.export({ type: 'spki', format: 'pem' }).toString(),
      validFrom, validUntil
    };
    const oldSig = signatureBytes(oldSignature), newSig = signatureBytes(newSignature);
    if (!oldSig || !newSig) return { ok: false, reason: 'rotation_signature_malformed' };
    const message = bytes(statement);
    const fingerprint = sha256(next.export({ type: 'spki', format: 'der' }));
    if ([...this.keys.values()].some(entry => entry.fingerprint === fingerprint)) return { ok: false, reason: 'rotation_key_already_bound' };
    if (!crypto.verify(null, message, old.entry.publicKey, oldSig) ||
        !crypto.verify(null, message, next, newSig)) return { ok: false, reason: 'rotation_proof_invalid' };
    this.keys.set(principalId + ':' + newKeyId, {
      principalId, keyId: newKeyId, publicKey: next, fingerprint,
      publicKeyPem: statement.newPublicKey, validFrom, validUntil, revoked: false
    });
    return { ok: true, principalId, oldKeyId, newKeyId };
  }

  verifyPrincipalSignature({ principalId, keyId, message, signature }) {
    try {
      const trusted = this.#lookup(principalId, keyId, this.now());
      if (!trusted.ok) return trusted;
      if (!(Buffer.isBuffer(message) || message instanceof Uint8Array) ||
          !(Buffer.isBuffer(signature) || signature instanceof Uint8Array)) {
        return { ok: false, reason: 'signature_input_malformed' };
      }
      const signedBytes = Buffer.from(signature);
      if (signedBytes.length !== 64) return { ok: false, reason: 'signature_malformed' };
      if (!crypto.verify(null, Buffer.from(message), trusted.entry.publicKey, signedBytes)) {
        return { ok: false, reason: 'signature_invalid' };
      }
      return { ok: true, principalId, keyId, fingerprint: trusted.entry.fingerprint };
    } catch {
      return { ok: false, reason: 'signature_input_malformed' };
    }
  }

  verifyTwoPrincipalAuthorization({ authorization, expectedScope }) {
    try {
      if (!authorization || typeof authorization !== 'object' ||
          authorization.version !== 1 || typeof authorization.scope !== 'string' ||
          typeof expectedScope !== 'string' || authorization.scope !== expectedScope ||
          !validTime(authorization.issuedAt) || !validTime(authorization.expiresAt) ||
          authorization.expiresAt <= authorization.issuedAt ||
          !Array.isArray(authorization.signatures) || authorization.signatures.length !== 2) {
        return { ok: false, reason: 'authorization_malformed' };
      }
      const now = this.now();
      if (!validTime(now) || now < authorization.issuedAt || now >= authorization.expiresAt) {
        return { ok: false, reason: 'authorization_expired_or_not_yet_valid' };
      }
      const envelope = {
        version: authorization.version,
        scope: authorization.scope,
        issuedAt: authorization.issuedAt,
        expiresAt: authorization.expiresAt,
        payload: authorization.payload
      };
      const message = bytes(envelope);
      const principals = new Set(), keyRefs = new Set();
      for (const signed of authorization.signatures) {
        if (!signed || typeof signed !== 'object' ||
            typeof signed.principalId !== 'string' || typeof signed.keyId !== 'string') {
          return { ok: false, reason: 'signature_entry_malformed' };
        }
        const principalId = signed.principalId, keyId = signed.keyId;
        const ref = principalId + ':' + keyId;
        if (principals.has(principalId) || keyRefs.has(ref)) return { ok: false, reason: 'two_distinct_principals_required' };
        const trusted = this.#lookup(principalId, keyId, now);
        if (!trusted.ok) return trusted;
        const sig = signatureBytes(signed.signature);
        if (!sig) return { ok: false, reason: 'signature_malformed' };
        const principalBoundMessage = bytes({
          purpose: 'heavenzfire-two-principal-authorization-v1', principalId, keyId, envelope
        });
        if (!crypto.verify(null, principalBoundMessage, trusted.entry.publicKey, sig)) return { ok: false, reason: 'signature_invalid' };
        principals.add(principalId);
        keyRefs.add(ref);
      }
      if (principals.size !== 2) return { ok: false, reason: 'two_distinct_principals_required' };
      return { ok: true, principals: [...principals].sort(), scope: authorization.scope, payloadSha256: sha256(message) };
    } catch {
      return { ok: false, reason: 'authorization_malformed' };
    }
  }

  exportPublicRegistry() {
    return [...this.keys.values()].map(entry => ({
      principalId: entry.principalId, keyId: entry.keyId, publicKey: entry.publicKeyPem,
      validFrom: entry.validFrom, validUntil: entry.validUntil, revoked: entry.revoked
    })).sort((a, b) => (a.principalId + ':' + a.keyId).localeCompare(b.principalId + ':' + b.keyId));
  }
}

module.exports = { Ed25519TrustRegistry, canonicalize, sha256 };
