'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createDotsCore, canonicalJson } = require('./dots-core.cjs');
const { createDotsServer } = require('./dots-server.cjs');
const { createDispatchLedger, createGithubEvidenceAdapter, ENVELOPE_SCHEMA } = require('./github-evidence-adapter.cjs');

const TOKEN = 'dots-test-token-' + 'x'.repeat(40);

async function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-dots-api-'));
  const owner = crypto.generateKeyPairSync('ed25519');
  const core = createDotsCore({ journalPath: path.join(dir, 'events.jsonl'), ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }) });
  const server = createDotsServer({ core, token: TOKEN, host: '127.0.0.1', port: 0, githubEvidenceAdapter: options.githubEvidenceAdapter });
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

test('GitHub dispatch requires Dots approval and reconciles only a verified current lease', async t => {
  const ledgerRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dots-github-ledger-'));
  t.after(() => fs.rmSync(ledgerRoot, { recursive: true, force: true }));
  const now = () => Date.now();
  const ledger = createDispatchLedger({ filePath: path.join(ledgerRoot, 'dispatch.jsonl') });
  let transportCalls = 0;
  const adapter = createGithubEvidenceAdapter({
    enabled: true,
    workflowAllowlist: ['heavenzfire-dots.yml'],
    ledger,
    now,
    credentialProvider: async () => 'test-github-token-' + 'x'.repeat(24),
    transport: async () => { transportCalls++; return { status: 204 }; },
    evidenceVerifier: async evidence => evidence.apiVerified === true
  });
  const { base, core, privateKey } = await setup(t, { githubEvidenceAdapter: adapter });
  const sourceCommit = 'b'.repeat(40);
  const created = await request(base, '/v1/tasks', 'POST', {
    title: 'Validate hardbake workflow',
    type: 'review',
    input: { sourceCommit, goal: 'Run bounded validation only.' }
  });
  assert.equal(created.status, 201);
  const task = (await created.json()).task;
  const envelope = {
    schema: ENVELOPE_SCHEMA,
    taskId: task.id,
    idempotencyKey: crypto.randomUUID(),
    inputDigest: core.taskDigest(task.id),
    sourceCommit,
    workflowId: 'heavenzfire-dots.yml',
    ref: 'hardbake/local-orchestrator-dots',
    capabilities: ['review', 'test'],
    expiresAt: now() + 60000
  };

  const blocked = await request(base, '/v1/github/dispatch', 'POST', { taskId: task.id, envelope });
  assert.equal(blocked.status, 409);
  assert.equal(transportCalls, 0);

  const approval = { approvedBy: 'local-owner', reason: 'Explicit Dots dispatch approval', issuedAt: now(), expiresAt: now() + 60000 };
  approval.signature = crypto.sign(null, Buffer.from(canonicalJson(core.approvalPayload(task.id, approval))), privateKey).toString('base64');
  assert.equal((await request(base, '/v1/tasks/' + task.id + '/approve', 'POST', approval)).status, 200);

  const dispatched = await request(base, '/v1/github/dispatch', 'POST', { taskId: task.id, envelope });
  assert.equal(dispatched.status, 202);
  assert.equal(transportCalls, 1);
  const duplicate = await request(base, '/v1/github/dispatch', 'POST', { taskId: task.id, envelope });
  assert.equal(duplicate.status, 200);
  assert.equal(transportCalls, 1);

  const claim = await request(base, '/v1/leases/claim', 'POST', { workerId: 'github-evidence-worker' });
  const lease = (await claim.json()).task;
  const evidence = {
    apiVerified: true,
    taskId: task.id,
    idempotencyKey: envelope.idempotencyKey,
    inputDigest: envelope.inputDigest,
    workflowId: envelope.workflowId,
    ref: envelope.ref,
    headSha: sourceCommit,
    runId: 99001,
    runStatus: 'completed',
    conclusion: 'success',
    artifactId: 88001, artifactName: 'dots-evidence-' + task.id + '-' + envelope.idempotencyKey,
    artifactDigest: 'c'.repeat(64),
    artifactExpiresAt: now() + 60000,
    workerId: lease.workerId,
    leaseGeneration: lease.leaseGeneration,
    issuedAt: now()
  };
  const reconciled = await request(base, '/v1/github/reconcile', 'POST', { taskId: task.id, envelope, evidence });
  assert.equal(reconciled.status, 200);
  const result = await reconciled.json();
  assert.equal(result.task.status, 'completed');
  assert.equal(result.task.result.githubEvidence.runId, 99001);
});

test('GitHub reconciliation cannot complete a task with stale or mismatched lease evidence', async t => {
  const ledgerRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dots-github-stale-'));
  t.after(() => fs.rmSync(ledgerRoot, { recursive: true, force: true }));
  const now = () => Date.now();
  const ledger = createDispatchLedger({ filePath: path.join(ledgerRoot, 'dispatch.jsonl') });
  const adapter = createGithubEvidenceAdapter({
    enabled: true,
    workflowAllowlist: ['heavenzfire-dots.yml'],
    ledger,
    now,
    evidenceVerifier: async () => true
  });
  const { base, core, privateKey } = await setup(t, { githubEvidenceAdapter: adapter });
  const sourceCommit = 'd'.repeat(40);
  const created = await request(base, '/v1/tasks', 'POST', { title: 'Stale evidence test', type: 'review', input: { sourceCommit } });
  const task = (await created.json()).task;
  const approval = { approvedBy: 'local-owner', reason: 'Lease test', issuedAt: now(), expiresAt: now() + 60000 };
  approval.signature = crypto.sign(null, Buffer.from(canonicalJson(core.approvalPayload(task.id, approval))), privateKey).toString('base64');
  await request(base, '/v1/tasks/' + task.id + '/approve', 'POST', approval);
  const lease = (await (await request(base, '/v1/leases/claim', 'POST', { workerId: 'current-worker' })).json()).task;
  const envelope = { schema: ENVELOPE_SCHEMA, taskId: task.id, idempotencyKey: crypto.randomUUID(), inputDigest: core.taskDigest(task.id), sourceCommit, workflowId: 'heavenzfire-dots.yml', ref: 'hardbake/local-orchestrator-dots', capabilities: ['review'], expiresAt: now() + 60000 };
  ledger.reserve(envelope);
  ledger.update(envelope.idempotencyKey, 'accepted', 'test_dispatch_accepted');
  const evidence = { apiVerified: true, taskId: task.id, idempotencyKey: envelope.idempotencyKey, inputDigest: envelope.inputDigest, workflowId: envelope.workflowId, ref: envelope.ref, headSha: sourceCommit, runId: 99002, runStatus: 'completed', conclusion: 'success', artifactId: 88002, artifactName: 'dots-evidence-' + task.id + '-' + envelope.idempotencyKey, artifactDigest: 'e'.repeat(64), artifactExpiresAt: now() + 60000, workerId: 'stale-worker', leaseGeneration: lease.leaseGeneration, issuedAt: now() };
  const response = await request(base, '/v1/github/reconcile', 'POST', { taskId: task.id, envelope, evidence });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).reconciliation.reason, 'lease_expired_or_fencing_mismatch');
  assert.equal(core.listTasks()[0].status, 'leased');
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
