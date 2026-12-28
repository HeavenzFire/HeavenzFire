'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDotsCore, canonicalJson } = require('./dots-core.cjs');
const { createDotsServer } = require('./dots-server.cjs');

const TOKEN = 'dots-console-test-' + 'x'.repeat(40);
function signedApproval(core, task, privateKey) {
  const approval = { approvedBy: 'local-owner', reason: 'Explicit console access test', issuedAt: Date.now(), expiresAt: Date.now() + 60000 };
  approval.signature = crypto.sign(null, Buffer.from(canonicalJson(core.approvalPayload(task.id, approval))), privateKey).toString('base64');
  return approval;
}
async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-browser-console-dots-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }), leaseMs: 120000 });
  const server = createDotsServer({ core, token: TOKEN, host: '127.0.0.1', port: 0 });
  const address = await server.listen();
  const base = 'http://127.0.0.1:' + address.port;
  t.after(async () => { await server.close(); core.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { dir, core, server, base, privateKey: owner.privateKey };
}
function consoleInput(tabId=7, origin='https://example.test') {
  const now = Date.now();
  return { consoleAccess: { schema: 'heavenzfire.browser.console-access.v1', capability: 'console.read', operations: ['console.read'], tabId, origin, issuedAt: now, expiresAt: now + 30000, durationMs: 30000, maxEvents: 10 } };
}
test('browser_console is a distinct Dots task type and cannot lease before owner signature', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dots-console-core-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }) });
  t.after(() => { core.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const task = core.createTask({ title: 'Capture console', type: 'browser_console', input: consoleInput(), maxRetries: 0 });
  assert.equal(task.status, 'awaiting_approval');
  assert.equal(core.claimNext('hf-browser-console', ['browser_console']), null);
  const approval = signedApproval(core, task, owner.privateKey);
  const approved = core.approveTask(task.id, approval);
  assert.equal(approved.status, 'queued');
  const lease = core.claimNext('hf-browser-console', ['browser_console']);
  assert.equal(lease.type, 'browser_console');
  assert.equal(lease.approved, true);
  assert.equal(lease.approval.signature, approval.signature);
});
test('invalid and substituted owner signatures are denied', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dots-console-signature-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }) });
  t.after(() => { core.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const task = core.createTask({ title: 'Capture console', type: 'browser_console', input: consoleInput(), maxRetries: 0 });
  assert.throws(() => core.approveTask(task.id, { approvedBy: 'local-owner', reason: 'Unsigned' }), { code: 'owner_signature_expired' });
  const wrong = core.createTask({ title: 'Other console', type: 'browser_console', input: consoleInput(8), idempotencyKey: 'other-console', maxRetries: 0 });
  const approval = signedApproval(core, wrong, owner.privateKey);
  assert.throws(() => core.approveTask(task.id, approval), { code: 'invalid_owner_signature' });
});
test('fenced console lease supports heartbeat and terminal owner revocation', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dots-console-lease-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }), leaseMs: 120000 });
  t.after(() => { core.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const task = core.createTask({ title: 'Capture console', type: 'browser_console', input: consoleInput(), maxRetries: 0 });
  core.approveTask(task.id, signedApproval(core, task, owner.privateKey));
  const lease = core.claimNext('hf-browser-console', ['browser_console']);
  const renewed = core.heartbeatTask(task.id, 'hf-browser-console', lease.leaseGeneration, 120000);
  assert.equal(renewed.status, 'leased');
  assert.throws(() => core.completeTask(task.id, 'other-worker', lease.leaseGeneration, { status: 'revoked' }), { code: 'lease_not_owned' });
  const revoked = core.completeTask(task.id, 'hf-browser-console', lease.leaseGeneration, { status: 'revoked', reason: 'owner_revoked' });
  assert.equal(revoked.status, 'completed');
  assert.equal(revoked.result.status, 'revoked');
});
test('authenticated loopback API rejects missing token and supports approved console lease lifecycle', async t => {
  const f = await setup(t);
  const unauth = await fetch(f.base + '/v1/status');
  assert.equal(unauth.status, 401);
  await unauth.arrayBuffer();
  const created = await fetch(f.base + '/v1/tasks', { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Capture console', type: 'browser_console', input: consoleInput(), maxRetries: 0 }) });
  assert.equal(created.status, 201);
  const task = (await created.json()).task;
  const approval = signedApproval(f.core, task, f.privateKey);
  const approved = await fetch(f.base + '/v1/tasks/' + task.id + '/approve', { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' }, body: JSON.stringify(approval) });
  assert.equal(approved.status, 200);
  await approved.arrayBuffer();
  const claim = await fetch(f.base + '/v1/leases/claim', { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' }, body: JSON.stringify({ workerId: 'hf-browser-console', types: ['browser_console'] }) });
  const lease = (await claim.json()).task;
  assert.equal(lease.id, task.id);
  const heartbeat = await fetch(f.base + '/v1/leases/heartbeat', { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' }, body: JSON.stringify({ taskId: task.id, workerId: 'hf-browser-console', leaseGeneration: lease.leaseGeneration, leaseMs: 120000 }) });
  assert.equal(heartbeat.status, 200);
  await heartbeat.arrayBuffer();
  const completed = await fetch(f.base + '/v1/tasks/' + task.id + '/complete', { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' }, body: JSON.stringify({ workerId: 'hf-browser-console', leaseGeneration: lease.leaseGeneration, result: { status: 'revoked', eventCount: 0 } }) });
  assert.equal(completed.status, 200);
  assert.equal((await completed.json()).task.result.status, 'revoked');
});
