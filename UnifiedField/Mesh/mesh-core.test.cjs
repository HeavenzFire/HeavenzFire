'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createIdentity, sign, verify, evaluate, NodeRegistry, createReplayGuard, requestPayload, createSignedHeaders } = require('./lib/index.cjs');
const { createMeshController } = require('./mesh-controller.cjs');

test('Ed25519 identity signs canonical payloads and rejects tampering', () => {
  const identity = createIdentity('node-test-01');
  const payload = { z: 2, a: 'mesh' };
  const signature = sign(identity, payload);
  assert.equal(verify(identity.publicKey, { a: 'mesh', z: 2 }, signature), true);
  assert.equal(verify(identity.publicKey, { a: 'tampered', z: 2 }, signature), false);
});

test('policy is explicit-allow and fail-closed', () => {
  const policy = { rules: [{ id: 'peerlink-only', effect: 'allow', subject: 'node-a', action: 'mesh:service:access', resource: 'peerlink' }] };
  assert.equal(evaluate(policy, { subject: 'node-a', action: 'mesh:service:access', resource: 'peerlink' }).allowed, true);
  assert.equal(evaluate(policy, { subject: 'node-a', action: 'mesh:service:access', resource: 'inference-fabric' }).allowed, false);
  assert.equal(evaluate(policy, { subject: 'node-a', action: 'unknown', resource: '*' }).allowed, false);
});

test('registry enrolls, heartbeats, redacts listing keys and revokes', () => {
  const identity = createIdentity('node-registry');
  const registry = new NodeRegistry();
  registry.enroll(identity.nodeId, identity.publicKey, { role: 'worker', unsafe: { nested: true } });
  assert.equal(registry.get(identity.nodeId).status, 'active');
  assert.equal(registry.heartbeat(identity.nodeId), true);
  assert.equal(Object.hasOwn(registry.list()[0], 'publicKey'), false);
  assert.equal(registry.revoke(identity.nodeId), true);
  assert.equal(registry.heartbeat(identity.nodeId), false);
});

test('replay guard rejects stale and repeated nonces', () => {
  let now = 100_000;
  const guard = createReplayGuard({ windowMs: 10_000, now: () => now });
  assert.equal(guard.accept('n1', 'abcdefghijklmnop', now), true);
  assert.equal(guard.accept('n1', 'abcdefghijklmnop', now), false);
  assert.equal(guard.accept('n1', 'qrstuvwxyzABCDEF', now - 50_000), false);
  now += 11_000;
  assert.equal(guard.accept('n1', 'abcdefghijklmnop', now), true);
});

test('controller requires strong admin token and protects enrollment', async t => {
  assert.throws(() => createMeshController({ adminToken: 'short' }), /at least 32/);
  const adminToken = crypto.randomBytes(32).toString('hex');
  const controller = createMeshController({ adminToken, registry: new NodeRegistry() });
  const address = await controller.listen(0, '127.0.0.1');
  t.after(() => controller.close());
  const base = 'http://127.0.0.1:' + address.port;

  const health = await fetch(base + '/health');
  assert.equal(health.status, 200);

  const identity = createIdentity('node-controller-test');
  const enrollBody = JSON.stringify({ nodeId: identity.nodeId, publicKey: identity.publicKey });
  const denied = await fetch(base + '/v1/nodes/enroll', { method: 'POST', body: enrollBody });
  assert.equal(denied.status, 401);

  const enrolled = await fetch(base + '/v1/nodes/enroll', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + adminToken, 'content-type': 'application/json' },
    body: enrollBody
  });
  assert.equal(enrolled.status, 201);

  const body = '{}';
  const headers = createSignedHeaders(identity, { method: 'POST', path: '/v1/heartbeat', body });
  const heartbeat = await fetch(base + '/v1/heartbeat', { method: 'POST', headers, body });
  assert.equal(heartbeat.status, 200);
  const replay = await fetch(base + '/v1/heartbeat', { method: 'POST', headers, body });
  assert.equal(replay.status, 401);

  const revoked = await fetch(base + '/v1/nodes/' + identity.nodeId + '/revoke', {
    method: 'POST', headers: { authorization: 'Bearer ' + adminToken }
  });
  assert.equal(revoked.status, 200);
  const afterRevokeHeaders = createSignedHeaders(identity, { method: 'POST', path: '/v1/heartbeat', body });
  const afterRevoke = await fetch(base + '/v1/heartbeat', { method: 'POST', headers: afterRevokeHeaders, body });
  assert.equal(afterRevoke.status, 401);
});


test('invalid signatures cannot consume a valid node nonce', () => {
  const identity = createIdentity('node-replay-hardening');
  const registry = new NodeRegistry();
  registry.enroll(identity.nodeId, identity.publicKey);
  const guard = createReplayGuard();
  const request = {
    nodeId: identity.nodeId, method: 'POST', path: '/v1/heartbeat',
    timestamp: Date.now(), nonce: 'nonce-value-1234567890', body: '{}'
  };
  const payload = requestPayload(request);
  const bad = { ...request, signature: 'invalid-signature' };
  const rejected = require('./lib/auth.cjs').verifyNodeRequest(registry, guard, bad);
  assert.equal(rejected.reason, 'invalid-signature');
  const valid = { ...request, signature: sign(identity, payload) };
  const accepted = require('./lib/auth.cjs').verifyNodeRequest(registry, guard, valid);
  assert.equal(accepted.ok, true);
});

test('registry rejects non-Ed25519 PEM keys during enrollment', () => {
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const registry = new NodeRegistry();
  const pem = rsa.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  assert.throws(() => registry.enroll('rsa-node', pem), /valid Ed25519 public key/);
});
