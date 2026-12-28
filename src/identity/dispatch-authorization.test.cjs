'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { IdentityKeyring } = require('./index.cjs');
const {
  PURPOSE,
  createAtomicNonceStore,
  createIdentityDispatchAuthorizer,
  manifestDigest
} = require('./dispatch-authorization.cjs');

async function fixture() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-identity-dispatch-'));
  const keyring = IdentityKeyring.create(path.join(directory, 'identity.keyring.json'),
    'test-only passphrase with enough length', { identityId: 'worker-identity-1' });
  const manifest = keyring.publicManifest();
  const nonceStore = createAtomicNonceStore({ directory: path.join(directory, 'nonces') });
  const request = Object.freeze({
    runId: 'run-001', taskId: 'task-001', roleId: 'architect',
    backendId: 'local-a', model: 'model-a', approvalId: null,
    goalDigest: crypto.createHash('sha256').update('goal').digest('hex')
  });
  function sign(payload = request) {
    return keyring.sign(payload, { purpose: PURPOSE, ttlMs: 60000 });
  }
  function authorizer(attestation = sign()) {
    return createIdentityDispatchAuthorizer({
      trustPins: { 'worker-identity-1': manifestDigest(manifest) },
      resolveCredential: async () => ({ identityId: 'worker-identity-1', attestation }),
      resolveTrust: async () => ({ manifest, manifestSha256: manifestDigest(manifest) }),
      nonceStore
    });
  }
  return { directory, keyring, manifest, nonceStore, request, sign, authorizer };
}

test('pinned identity attestation authorizes exact Hive dispatch scope once', async () => {
  const f = await fixture();
  try {
    const authorize = f.authorizer();
    const first = await authorize(f.request);
    assert.equal(first.decision, 1);
    assert.equal(first.taskId, f.request.taskId);
    assert.equal(first.approvalId, f.request.approvalId);
    const replay = await authorize(f.request);
    assert.equal(replay.decision, 0);
    assert.deepEqual(replay.reasons, ['attestation_replay']);
  } finally {
    f.keyring.close();
    f.nonceStore.close();
    await fs.rm(f.directory, { recursive: true, force: true });
  }
});

test('identity dispatch fails closed for scope mismatch and changed trust material', async () => {
  const f = await fixture();
  try {
    const wrongScope = f.sign({ ...f.request, roleId: 'different-role' });
    const denied = await f.authorizer(wrongScope)(f.request);
    assert.equal(denied.decision, 0);
    assert.deepEqual(denied.reasons, ['identity_attestation_scope_mismatch']);

    const valid = f.authorizer();
    const mismatchedPin = createIdentityDispatchAuthorizer({
      trustPins: { 'worker-identity-1': '0'.repeat(64) },
      resolveCredential: async () => ({ identityId: 'worker-identity-1', attestation: f.sign() }),
      resolveTrust: async () => ({ manifest: f.manifest }),
      nonceStore: f.nonceStore
    });
    const trustDenied = await mismatchedPin(f.request);
    assert.equal(trustDenied.decision, 0);
    assert.deepEqual(trustDenied.reasons, ['identity_trust_pin_mismatch']);
    assert.equal((await valid(f.request)).decision, 1);
  } finally {
    f.keyring.close();
    f.nonceStore.close();
    await fs.rm(f.directory, { recursive: true, force: true });
  }
});

test('atomic nonce claim permits only one concurrent consumer and survives restart', async () => {
  const f = await fixture();
  const attestation = f.sign();
  const nonce = attestation.statement.nonce;
  const input = {
    identityId: f.manifest.identityId,
    keyId: attestation.statement.keyId,
    nonce,
    expiresAt: attestation.statement.expiresAt
  };
  const directory = path.join(f.directory, 'race-nonces');
  const stores = Array.from({ length: 12 }, () => createAtomicNonceStore({ directory }));
  try {
    const results = await Promise.all(stores.map(store => store.consume(input)));
    assert.equal(results.filter(x => x.consumed === true).length, 1);
    assert.equal(results.filter(x => x.reason === 'attestation_replay').length, 11);
    const restarted = createAtomicNonceStore({ directory });
    try {
      assert.deepEqual(await restarted.consume(input), { consumed: false, reason: 'attestation_replay' });
    } finally {
      restarted.close();
    }
  } finally {
    for (const store of stores) store.close();
    f.keyring.close();
    f.nonceStore.close();
    await fs.rm(f.directory, { recursive: true, force: true });
  }
});

test('trust pin rejects malformed or absent identity trust configuration', async () => {
  assert.throws(() => createIdentityDispatchAuthorizer({}), /identity_credential_resolver_required/);
  const f = await fixture();
  try {
    const missingPin = createIdentityDispatchAuthorizer({
      trustPins: {},
      resolveCredential: async () => ({ identityId: 'worker-identity-1', attestation: f.sign() }),
      resolveTrust: async () => ({ manifest: f.manifest }),
      nonceStore: f.nonceStore
    });
    const result = await missingPin(f.request);
    assert.equal(result.decision, 0);
    assert.deepEqual(result.reasons, ['identity_trust_pin_missing']);
  } finally {
    f.keyring.close();
    f.nonceStore.close();
    await fs.rm(f.directory, { recursive: true, force: true });
  }
});
