'use strict';

const crypto = require('node:crypto');

const HASH_PATTERN = /^[a-f0-9]{64}$/i;

function digest(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function createCredentialVerifier(value, { isHash = false } = {}) {
  const verifier = isHash ? String(value || '').toLowerCase() : digest(String(value || ''));
  const configured = isHash ? HASH_PATTERN.test(verifier) : String(value || '').length >= 40;
  const expected = configured ? Buffer.from(verifier, 'hex') : Buffer.alloc(32);
  return Object.freeze({
    configured,
    fingerprint: configured ? verifier.slice(0, 16) : null,
    verify(candidate) {
      if (!configured || typeof candidate !== 'string') return false;
      const actual = Buffer.from(digest(candidate), 'hex');
      return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    }
  });
}

function credentialFingerprint(token) {
  return credentialHash(token).slice(0, 16);
}

function credentialHash(token) {
  return digest(String(token));
}

module.exports = { createCredentialVerifier, credentialFingerprint, credentialHash };
