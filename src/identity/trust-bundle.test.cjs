'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { canonicalize, fingerprint } = require('./index.cjs');
const { PROTOCOL, verifySignedTrustBundle } = require('./trust-bundle.cjs');

function fixture(overrides = {}) {
  const pair = crypto.generateKeyPairSync('ed25519');
  const privateKey = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const now = 50000;
  const statement = {
    protocol: PROTOCOL,
    rootKeyId: fingerprint(publicKey),
    generation: 7,
    issuedAt: now,
    expiresAt: now + 60000,
    entries: [
      { identityId: 'worker-a', manifestSha256: 'a'.repeat(64), status: 'active' },
      { identityId: 'worker-b', manifestSha256: 'b'.repeat(64), status: 'revoked' }
    ],
    ...overrides
  };
  const signature = crypto.sign(null, Buffer.from(canonicalize(statement)), pair.privateKey).toString('base64url');
  return { publicKey, bundle: { statement, signature }, now };
}

test('root-signed trust bundle yields only active pinned identities', () => {
  const f = fixture();
  const result = verifySignedTrustBundle(f.bundle, f.publicKey, { now: f.now, minGeneration: 7 });
  assert.equal(result.ok, true);
  assert.equal(result.generation, 7);
  assert.deepEqual({ ...result.trustPins }, { 'worker-a': 'a'.repeat(64) });
});

test('trust bundle rejects tampering, wrong root and rollback checkpoint', () => {
  const f = fixture();
  const tampered = {
    ...f.bundle,
    statement: {
      ...f.bundle.statement,
      entries: [{ identityId: 'worker-a', manifestSha256: 'c'.repeat(64), status: 'active' }]
    }
  };
  assert.equal(verifySignedTrustBundle(tampered, f.publicKey, { now: f.now, minGeneration: 1 }).reason,
    'trust_bundle_signature_invalid');

  const other = crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString();
  assert.equal(verifySignedTrustBundle(f.bundle, other, { now: f.now, minGeneration: 1 }).reason,
    'trust_root_key_mismatch');
  assert.equal(verifySignedTrustBundle(f.bundle, f.publicKey, { now: f.now, minGeneration: 8 }).reason,
    'trust_bundle_fields_invalid_or_stale');
});

test('expired, malformed and duplicate trust entries fail closed', () => {
  const f = fixture({ expiresAt: 50000 + 86400001 });
  assert.equal(verifySignedTrustBundle(f.bundle, f.publicKey, { now: f.now, minGeneration: 1 }).reason,
    'trust_bundle_fields_invalid_or_stale');

  const duplicate = fixture({
    entries: [
      { identityId: 'worker-a', manifestSha256: 'a'.repeat(64), status: 'active' },
      { identityId: 'worker-a', manifestSha256: 'b'.repeat(64), status: 'active' }
    ]
  });
  assert.equal(verifySignedTrustBundle(duplicate.bundle, duplicate.publicKey,
    { now: duplicate.now, minGeneration: 1 }).reason, 'trust_bundle_entry_invalid');
});
