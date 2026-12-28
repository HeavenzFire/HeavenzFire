'use strict';

const crypto = require('node:crypto');
const { canonicalize, fingerprint } = require('./index.cjs');

const PROTOCOL = 'heavenzfire.identity-trust-bundle.v1';
const MAX_TTL = 86400000;

function verifySignedTrustBundle(bundle, rootPublicKey, options = {}) {
  try {
    const now = options.now === undefined ? Date.now() : options.now;
    const minGeneration = options.minGeneration;
    if (!Number.isSafeInteger(now) || !Number.isSafeInteger(minGeneration) || minGeneration < 0) {
      return { ok: false, reason: 'trust_checkpoint_invalid' };
    }
    if (!bundle || !bundle.statement || typeof bundle.signature !== 'string') {
      return { ok: false, reason: 'trust_bundle_malformed' };
    }
    const statement = bundle.statement;
    if (statement.protocol !== PROTOCOL ||
        !Number.isSafeInteger(statement.generation) || statement.generation < 1 ||
        statement.generation < minGeneration ||
        !Number.isSafeInteger(statement.issuedAt) ||
        !Number.isSafeInteger(statement.expiresAt) ||
        statement.expiresAt <= statement.issuedAt ||
        statement.expiresAt - statement.issuedAt > MAX_TTL ||
        now < statement.issuedAt || now > statement.expiresAt ||
        !Array.isArray(statement.entries)) {
      return { ok: false, reason: 'trust_bundle_fields_invalid_or_stale' };
    }
    if (fingerprint(rootPublicKey) !== statement.rootKeyId) {
      return { ok: false, reason: 'trust_root_key_mismatch' };
    }
    if (!/^[A-Za-z0-9_-]{86}$/.test(bundle.signature)) {
      return { ok: false, reason: 'trust_bundle_signature_malformed' };
    }
    const signature = Buffer.from(bundle.signature, 'base64url');
    if (signature.length !== 64 ||
        !crypto.verify(null, Buffer.from(canonicalize(statement)),
          crypto.createPublicKey(rootPublicKey), signature)) {
      return { ok: false, reason: 'trust_bundle_signature_invalid' };
    }

    const trustPins = Object.create(null);
    const seen = new Set();
    for (const entry of statement.entries) {
      if (!entry || typeof entry.identityId !== 'string' ||
          !/^[A-Za-z0-9._-]{1,96}$/.test(entry.identityId) ||
          seen.has(entry.identityId) ||
          !/^[a-f0-9]{64}$/.test(entry.manifestSha256) ||
          !['active', 'revoked'].includes(entry.status)) {
        return { ok: false, reason: 'trust_bundle_entry_invalid' };
      }
      seen.add(entry.identityId);
      if (entry.status === 'active') trustPins[entry.identityId] = entry.manifestSha256;
    }
    return {
      ok: true,
      generation: statement.generation,
      issuedAt: statement.issuedAt,
      expiresAt: statement.expiresAt,
      trustPins: Object.freeze(trustPins),
      entryCount: statement.entries.length
    };
  } catch {
    return { ok: false, reason: 'trust_bundle_verification_error' };
  }
}

module.exports = { PROTOCOL, MAX_TTL, verifySignedTrustBundle };
