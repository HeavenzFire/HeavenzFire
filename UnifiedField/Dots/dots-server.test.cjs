'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createDotsCore, canonicalJson } = require('./dots-core.cjs');
const { createDotsServer } = require('./dots-server.cjs');

const TOKEN = 'dots-test-token-' + 'x'.repeat(40);

async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-dots-api-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }) });
  const server = createDotsServer({ core, token: TOKEN, host: '127.0.0.1', port: 0 });
  const address = await server.listen();
  const base = 'http://127.0.0.1:' + address.port;
  t.after(async () => { await server.close(); core.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { base, core, privateKey: owner.privateKey };
}

function request(base, route, method = 'GET', body, token = TOKEN) {
  return fetch(new URL(route, base), {
    method,
    headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

test('server refuses non-loopback binds and weak tokens', () => {
  assert.throws(() => createDotsServer({ core: {}, token: TOKEN, host: '0.0.0.0' }), /loopback only/);
  assert.throws(() => createDotsServer({ core: {}, token: 'weak' }), /at least 32 characters/);
});

test('health is liveness-only and protected routes require a bearer token', async t => {
  const { base } = await setup(t);
  const health = await request(base, '/health', 'GET', undefined, null);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).scope, 'process-liveness-only');
  const denied = await request(base, '/v1/status', 'GET', undefined, null);
  assert.equal(denied.status, 401);
});

test('authenticated API creates, approves, leases, and completes a task', async t => {
  const { base, core, privateKey } = await setup(t);
  const created = await request(base, '/v1/tasks', 'POST', { title: 'Review branch', type: 'review', input: { branch: 'feature' } });
  assert.equal(created.status, 201);
  const task = (await created.json()).task;
  assert.equal(task.status, 'awaiting_approval');
  const approval = { approvedBy: 'local-owner', reason: 'Explicitly requested review', issuedAt: Date.now(), expiresAt: Date.now() + 60000 };
  approval.signature = crypto.sign(null, Buffer.from(canonicalJson(core.approvalPayload(task.id, approval))), privateKey).toString('base64');
  const approved = await request(base, '/v1/tasks/' + task.id + '/approve', 'POST', approval);
  assert.equal((await approved.json()).task.status, 'queued');
  const claimed = await request(base, '/v1/leases/claim', 'POST', { workerId: 'local-worker' });
  const lease = (await claimed.json()).task;
  assert.equal(lease.id, task.id);
  const completed = await request(base, '/v1/tasks/' + task.id + '/complete', 'POST', { workerId: 'local-worker', leaseGeneration: lease.leaseGeneration, result: { outcome: 'reviewed' } });
  assert.equal((await completed.json()).task.status, 'completed');
});

test('oversized and malformed request bodies are rejected', async t => {
  const { base } = await setup(t);
  const malformed = await fetch(new URL('/v1/tasks', base), { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' }, body: '{' });
  assert.equal(malformed.status, 400);
  const oversized = await fetch(new URL('/v1/tasks', base), { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' }, body: JSON.stringify({ padding: 'x'.repeat(70000) }) });
  assert.equal(oversized.status, 413);
});

test('signed owner control endpoint pauses lease admission', async t => {
  const { base, core, privateKey } = await setup(t);
  const control = { action: 'pause', reason: 'Operator pause test', issuedAt: Date.now(), expiresAt: Date.now() + 60000 };
  control.signature = crypto.sign(null, Buffer.from(canonicalJson(core.controlPayload(control))), privateKey).toString('base64');
  const response = await request(base, '/v1/control/run-state', 'POST', control);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).control.paused, true);
  const status = await request(base, '/v1/status');
  assert.equal((await status.json()).status.paused, true);
});

test('authenticated lease API supports heartbeat and delayed cooperative release', async t => {
  const { base, core, privateKey } = await setup(t);
  const created = await request(base, '/v1/tasks', 'POST', { title: 'Lease API test', type: 'review', input: { goal: 'exercise lease API' }, maxRetries: 1 });
  const task = (await created.json()).task;
  const approval = { approvedBy: 'local-owner', reason: 'Lease API test approval', issuedAt: Date.now(), expiresAt: Date.now() + 60000 };
  approval.signature = crypto.sign(null, Buffer.from(canonicalJson(core.approvalPayload(task.id, approval))), privateKey).toString('base64');
  await request(base, '/v1/tasks/' + task.id + '/approve', 'POST', approval);
  const claim = await request(base, '/v1/leases/claim', 'POST', { workerId: 'lease-api-worker' });
  const lease = (await claim.json()).task;
  const heartbeat = await request(base, '/v1/leases/heartbeat', 'POST', { taskId: task.id, workerId: 'lease-api-worker', leaseGeneration: lease.leaseGeneration, leaseMs: 120000 });
  assert.equal(heartbeat.status, 200);
  const release = await request(base, '/v1/leases/release', 'POST', { taskId: task.id, workerId: 'lease-api-worker', leaseGeneration: lease.leaseGeneration, reason: 'capacity_busy', delayMs: 1000 });
  assert.equal(release.status, 200);
  assert.equal((await release.json()).task.status, 'queued');
});
