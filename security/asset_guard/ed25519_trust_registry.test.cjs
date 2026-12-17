'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Ed25519TrustRegistry, canonicalize } = require('./ed25519_trust_registry.cjs');

const NOW = 1_800_000_000_000;
function pair() {
  const p = crypto.generateKeyPairSync('ed25519');
  return {
    privateKey: p.privateKey,
    publicKey: p.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  };
}
function sign(key, value) {
  return crypto.sign(null, Buffer.from(canonicalize(value)), key).toString('base64url');
}
function signAuthorization(key, principalId, keyId, envelope) {
  return sign(key, { purpose: 'heavenzfire-two-principal-authorization-v1', principalId, keyId, envelope });
}
function fixture() {
  const a = pair(), b = pair(), outsider = pair();
  const registry = new Ed25519TrustRegistry({ now: () => NOW, trustedKeys: [
    { principalId: 'coordinator-a', keyId: 'key-a1', publicKey: a.publicKey, validFrom: NOW - 1000, validUntil: NOW + 100000 },
    { principalId: 'guardian-b', keyId: 'key-b1', publicKey: b.publicKey, validFrom: NOW - 1000, validUntil: NOW + 100000 }
  ]});
  const authorization = {
    version: 1, scope: 'asset:restore:case-7', issuedAt: NOW - 100, expiresAt: NOW + 5000,
    payload: { caseId: 'case-7', action: 'prepare-dry-run' }, signatures: []
  };
  const envelope = { version: authorization.version, scope: authorization.scope,
    issuedAt: authorization.issuedAt, expiresAt: authorization.expiresAt, payload: authorization.payload };
  authorization.signatures = [
    { principalId: 'coordinator-a', keyId: 'key-a1', signature: signAuthorization(a.privateKey, 'coordinator-a', 'key-a1', envelope) },
    { principalId: 'guardian-b', keyId: 'key-b1', signature: signAuthorization(b.privateKey, 'guardian-b', 'key-b1', envelope) }
  ];
  return { a, b, outsider, registry, authorization, envelope };
}

test('accepts exactly two distinct trusted principals signing the same scoped envelope', () => {
  const f = fixture();
  assert.equal(f.registry.verifyTwoPrincipalAuthorization({ authorization: f.authorization, expectedScope: 'asset:restore:case-7' }).ok, true);
});
test('rejects payload tampering', () => {
  const f = fixture(), changed = structuredClone(f.authorization);
  changed.payload.action = 'erase';
  assert.equal(f.registry.verifyTwoPrincipalAuthorization({ authorization: changed, expectedScope: changed.scope }).reason, 'signature_invalid');
});
test('rejects wrong-key signatures', () => {
  const f = fixture(), changed = structuredClone(f.authorization);
  changed.signatures[0].signature = signAuthorization(f.outsider.privateKey, 'coordinator-a', 'key-a1', f.envelope);
  assert.equal(f.registry.verifyTwoPrincipalAuthorization({ authorization: changed, expectedScope: changed.scope }).reason, 'signature_invalid');
});
test('revocation is immediately enforced', () => {
  const f = fixture();
  assert.equal(f.registry.revoke('guardian-b', 'key-b1'), true);
  assert.equal(f.registry.verifyTwoPrincipalAuthorization({ authorization: f.authorization, expectedScope: f.authorization.scope }).reason, 'key_revoked');
});
test('rotation requires old-key and new-key proof and adds no implicit trust', () => {
  const f = fixture(), next = pair();
  const statement = {
    purpose: 'heavenzfire-ed25519-key-rotation-v1', principalId: 'coordinator-a',
    oldKeyId: 'key-a1', newKeyId: 'key-a2', newPublicKey: next.publicKey,
    validFrom: NOW, validUntil: NOW + 200000
  };
  const rotated = f.registry.rotate({
    principalId: statement.principalId, oldKeyId: statement.oldKeyId, newKeyId: statement.newKeyId,
    newPublicKey: next.publicKey, validFrom: statement.validFrom, validUntil: statement.validUntil,
    oldSignature: sign(f.a.privateKey, statement), newSignature: sign(next.privateKey, statement)
  });
  assert.equal(rotated.ok, true);
  assert.equal(f.registry.exportPublicRegistry().some(x => x.keyId === 'key-a2'), true);
  assert.equal(f.registry.verifyTwoPrincipalAuthorization({ authorization: f.authorization, expectedScope: f.authorization.scope }).ok, true);
});
test('rejects expired authorization and expired registry keys', () => {
  const f = fixture(), expired = structuredClone(f.authorization);
  expired.expiresAt = NOW - 1;
  assert.equal(f.registry.verifyTwoPrincipalAuthorization({ authorization: expired, expectedScope: expired.scope }).reason, 'authorization_expired_or_not_yet_valid');
  const expiring = new Ed25519TrustRegistry({ now: () => NOW, trustedKeys: [
    { principalId: 'a', keyId: 'a1', publicKey: f.a.publicKey, validFrom: NOW - 10, validUntil: NOW - 1 }
  ]});
  assert.equal(expiring.verifyTwoPrincipalAuthorization({ authorization: f.authorization, expectedScope: f.authorization.scope }).ok, false);
});
test('rejects unknown principal/key references', () => {
  const f = fixture(), changed = structuredClone(f.authorization);
  changed.signatures[0].principalId = 'unknown-principal';
  assert.equal(f.registry.verifyTwoPrincipalAuthorization({ authorization: changed, expectedScope: changed.scope }).reason, 'key_unknown');
});
test('rejects malformed signatures and malformed authorization envelopes', () => {
  const f = fixture(), changed = structuredClone(f.authorization);
  changed.signatures[0].signature = 'not-a-signature';
  assert.equal(f.registry.verifyTwoPrincipalAuthorization({ authorization: changed, expectedScope: changed.scope }).reason, 'signature_malformed');
  assert.equal(f.registry.verifyTwoPrincipalAuthorization({ authorization: null, expectedScope: 'x' }).reason, 'authorization_malformed');
});
test('rejects scope substitution even if the caller supplies a different expected scope', () => {
  const f = fixture();
  assert.equal(f.registry.verifyTwoPrincipalAuthorization({ authorization: f.authorization, expectedScope: 'asset:delete:case-7' }).reason, 'authorization_malformed');
});
test('rejects a signed scope changed by an intermediary even when the verifier expects that changed scope', () => {
  const f = fixture(), changed = structuredClone(f.authorization);
  changed.scope = 'asset:delete:case-7';
  assert.equal(f.registry.verifyTwoPrincipalAuthorization({ authorization: changed, expectedScope: changed.scope }).reason, 'signature_invalid');
});
test('rejects duplicate principals even when two different keys are supplied', () => {
  const f = fixture(), changed = structuredClone(f.authorization);
  changed.signatures[1].principalId = 'coordinator-a';
  changed.signatures[1].keyId = 'key-a1';
  assert.equal(f.registry.verifyTwoPrincipalAuthorization({ authorization: changed, expectedScope: changed.scope }).reason, 'two_distinct_principals_required');
});
test('canonicalization rejects accessors, cycles, sparse arrays and unsafe values', () => {
  const cycle = {}; cycle.self = cycle;
  const accessor = {}; Object.defineProperty(accessor, 'x', { enumerable: true, get() { return 1; } });
  const sparse = []; sparse.length = 1;
  assert.throws(() => canonicalize(cycle), /canonical/);
  assert.throws(() => canonicalize(accessor), /canonical/);
  assert.throws(() => canonicalize(sparse), /canonical/);
  assert.throws(() => canonicalize({ x: Infinity }), /canonical/);
});
test('public registry export never contains private key material', () => {
  const f = fixture(), exported = JSON.stringify(f.registry.exportPublicRegistry());
  assert.equal(exported.includes('PRIVATE KEY'), false);
  assert.equal(exported.includes('privateKey'), false);
});

const crossRuntimeVector = require('./ed25519_cross_runtime_vector.json');

test('verifies the shared Python-generated Ed25519 authorization vector', () => {
  const registry = new Ed25519TrustRegistry({
    now: () => 1_800_000_000_000,
    trustedKeys: [crossRuntimeVector.trusted_key]
  });
  const message = Buffer.from(canonicalize(crossRuntimeVector.record), 'utf8');
  const signature = Buffer.from(crossRuntimeVector.signature_base64url, 'base64url');
  const result = registry.verifyPrincipalSignature({
    principalId: crossRuntimeVector.record.principal_id,
    keyId: crossRuntimeVector.record.key_id,
    message,
    signature
  });
  assert.equal(result.ok, true);
});

test('Node Ed25519 signing matches the deterministic Python vector', () => {
  const seed = Buffer.from(crossRuntimeVector.test_only_private_seed_hex, 'hex');
  const pkcs8Prefix = Buffer.from('302e020100300506032b657004220420', 'hex');
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Prefix, seed]), format: 'der', type: 'pkcs8'
  });
  const message = Buffer.from(canonicalize(crossRuntimeVector.record), 'utf8');
  const signature = crypto.sign(null, message, privateKey);
  assert.equal(signature.toString('base64url'), crossRuntimeVector.signature_base64url);
});

test('principal-bound verifier rejects substitution, revocation and tampering', () => {
  const registry = new Ed25519TrustRegistry({
    now: () => 1_800_000_000_000,
    trustedKeys: [crossRuntimeVector.trusted_key]
  });
  const message = Buffer.from(canonicalize(crossRuntimeVector.record), 'utf8');
  const signature = Buffer.from(crossRuntimeVector.signature_base64url, 'base64url');
  assert.equal(registry.verifyPrincipalSignature({
    principalId: 'different-principal',
    keyId: crossRuntimeVector.record.key_id, message, signature
  }).ok, false);
  assert.equal(registry.verifyPrincipalSignature({
    principalId: crossRuntimeVector.record.principal_id,
    keyId: crossRuntimeVector.record.key_id,
    message: Buffer.from(message.toString('utf8') + 'tamper'), signature
  }).reason, 'signature_invalid');
  registry.revoke(crossRuntimeVector.record.principal_id, crossRuntimeVector.record.key_id);
  assert.equal(registry.verifyPrincipalSignature({
    principalId: crossRuntimeVector.record.principal_id,
    keyId: crossRuntimeVector.record.key_id, message, signature
  }).reason, 'key_revoked');
});
