'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { canonicalize, fingerprint } = require('./index.cjs');
const { PROTOCOL } = require('./trust-bundle.cjs');
const { bundleDigest, verifyAndAdvanceTrustCheckpoint } = require('./trust-checkpoint.cjs');

function signedBundle(pair, generation, entries = []) {
  const now = 50000;
  const statement = {
    protocol: PROTOCOL,
    rootKeyId: fingerprint(pair.publicKey),
    generation,
    issuedAt: now,
    expiresAt: now + 60000,
    entries
  };
  return {
    statement,
    signature: crypto.sign(null, Buffer.from(canonicalize(statement)), pair.privateKey).toString('base64url')
  };
}

function fixtureStore(generation = 0, digest = null) {
  let state = { generation, bundleSha256: digest, revision: 'r0' };
  let serial = 0;
  return {
    async read() { return { ...state }; },
    async compareAndSet({ expectedRevision, generation: next, bundleSha256 }) {
      if (state.revision !== expectedRevision) return false;
      state = { generation: next, bundleSha256, revision: 'r' + (++serial) };
      return true;
    },
    snapshot() { return { ...state }; }
  };
}

function rootPair() {
  const pair = crypto.generateKeyPairSync('ed25519');
  return {
    privateKey: pair.privateKey,
    publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  };
}

test('checkpoint advances only after a valid signed bundle and records its digest', async () => {
  const root = rootPair();
  const bundle = signedBundle(root, 3, [
    { identityId: 'worker-a', manifestSha256: 'a'.repeat(64), status: 'active' }
  ]);
  const store = fixtureStore();
  const result = await verifyAndAdvanceTrustCheckpoint(bundle, root.publicKey, store, { now: 50001 });
  assert.equal(result.ok, true);
  assert.equal(result.checkpointAdvanced, true);
  assert.deepEqual(store.snapshot(), {
    generation: 3,
    bundleSha256: bundleDigest(bundle),
    revision: 'r1'
  });
});

test('checkpoint rejects rollback and same-generation equivocation', async () => {
  const root = rootPair();
  const first = signedBundle(root, 4);
  const store = fixtureStore(4, bundleDigest(first));
  const old = signedBundle(root, 3);
  assert.equal((await verifyAndAdvanceTrustCheckpoint(old, root.publicKey, store, { now: 50001 })).ok, false);

  const fork = signedBundle(root, 4, [
    { identityId: 'worker-z', manifestSha256: 'f'.repeat(64), status: 'active' }
  ]);
  assert.equal((await verifyAndAdvanceTrustCheckpoint(fork, root.publicKey, store, { now: 50001 })).reason,
    'trust_bundle_generation_equivocation');
});

test('concurrent checkpoint writers retry against the winning generation', async () => {
  const root = rootPair();
  const store = fixtureStore();
  const bundle5 = signedBundle(root, 5);
  const bundle6 = signedBundle(root, 6);
  const results = await Promise.all([
    verifyAndAdvanceTrustCheckpoint(bundle5, root.publicKey, store, { now: 50001 }),
    verifyAndAdvanceTrustCheckpoint(bundle6, root.publicKey, store, { now: 50001 })
  ]);
  assert.equal(store.snapshot().generation, 6);
  assert.ok(results.some(r => r.ok && r.generation === 6));
  const final = await verifyAndAdvanceTrustCheckpoint(bundle5, root.publicKey, store, { now: 50001 });
  assert.equal(final.ok, false);
});

test('checkpoint fails closed for absent, malformed, or failing stores', async () => {
  const root = rootPair();
  const bundle = signedBundle(root, 1);
  assert.equal((await verifyAndAdvanceTrustCheckpoint(bundle, root.publicKey, null, { now: 50001 })).reason,
    'trust_checkpoint_store_unavailable');
  const malformed = { async read() { return { generation: -1, bundleSha256: null, revision: 'r0' }; }, async compareAndSet() { return true; } };
  assert.equal((await verifyAndAdvanceTrustCheckpoint(bundle, root.publicKey, malformed, { now: 50001 })).reason,
    'trust_checkpoint_record_invalid');
  const failed = { async read() { throw new Error('offline'); }, async compareAndSet() { return false; } };
  assert.equal((await verifyAndAdvanceTrustCheckpoint(bundle, root.publicKey, failed, { now: 50001 })).reason,
    'trust_checkpoint_read_failed');
});
