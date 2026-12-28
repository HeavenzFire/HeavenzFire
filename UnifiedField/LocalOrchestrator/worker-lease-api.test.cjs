'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createOrchestrator } = require('./orchestrator.cjs');

const TOKEN = 't'.repeat(48);
const APPROVAL_EVIDENCE = Object.freeze({ fixture: 'operator-approval-fixture' });
async function verifier({ action, subject, evidence }) {
  assert.equal(action, 'execute_task');
  assert.equal(typeof subject.taskId, 'string');
  assert.match(subject.goalHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(evidence, APPROVAL_EVIDENCE);
  return {
    approved: true, approvalId: 'approval-' + subject.taskId,
    approvedBy: 'test-operator', reason: 'Explicit integration-test approval',
    method: 'injected-test-verifier', verifiedAt: '2026-12-01T00:00:00.000Z'
  };
}
function sha(value) { return crypto.createHash('sha256').update(value).digest('hex'); }

async function withApp(fn, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-worker-api-'));
  const app = createOrchestrator({
    port: 0,
    ledgerPath: path.join(dir, 'tasks.jsonl'),
    workerLeaseLogPath: path.join(dir, 'worker-leases.jsonl'),
    apiToken: options.apiToken === undefined ? TOKEN : options.apiToken,
    approvalVerifier: verifier,
    invoke: async ({ agent }) => ({ agentId: agent.id, state: 'completed', output: 'test' }),
    ...options
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + app.server.address().port;
  async function request(route, body, method = 'POST', authorized = true) {
    const response = await fetch(base + route, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(authorized ? { authorization: 'Bearer ' + TOKEN } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  }
  try { await fn({ app, request, base }); }
  finally {
    await new Promise(resolve => app.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('worker fleet API only enqueues a task after task-bound human approval', async () => {
  await withApp(async ({ request }) => {
    const proposed = await request('/api/tasks', { goal: 'Review a bounded patch with evidence.' });
    assert.equal(proposed.status, 201);
    const taskId = proposed.body.task.id;
    const unapproved = await request('/api/worker-fleet/enqueue', { taskId });
    assert.equal(unapproved.status, 409);
    assert.equal(unapproved.body.error, 'trusted_human_approval_required');

    const approved = await request('/api/tasks/' + taskId + '/approve', {
      approve: true,
      approvalContext: { taskId, goalHash: sha('Review a bounded patch with evidence.') },
      approvalEvidence: APPROVAL_EVIDENCE
    });
    assert.equal(approved.status, 200);

    const queued = await request('/api/worker-fleet/enqueue', { taskId, requiredCapabilities: ['read'], maxAttempts: 2 });
    assert.equal(queued.status, 202);
    assert.equal(queued.body.task.status, 'queued');
    assert.equal(queued.body.approvalId, 'approval-' + taskId);
  });
});

test('worker API registers, leases, heartbeats and completes with secret lease tokens', async () => {
  await withApp(async ({ request }) => {
    const proposed = await request('/api/tasks', { goal: 'Execute an approved evidence review.', correlationId: 'incident-42' });
    const taskId = proposed.body.task.id;
    assert.match(proposed.body.task.traceId, /^[A-Za-z0-9-]{36}$/);
    assert.equal(proposed.body.task.correlationId, 'incident-42');
    const approved = await request('/api/tasks/' + taskId + '/approve', {
      approve: true,
      approvalContext: { taskId, goalHash: sha('Execute an approved evidence review.') },
      approvalEvidence: APPROVAL_EVIDENCE
    });
    assert.equal(approved.status, 200);
    assert.equal((await request('/api/worker-fleet/enqueue', { taskId, requiredCapabilities: ['review'] })).status, 202);
    assert.equal((await request('/api/worker-fleet/register', { workerId: 'test-worker', role: 'reviewer', backend: 'test', capabilities: ['review'] })).status, 201);
    assert.equal((await request('/api/worker-fleet/heartbeat-worker', { workerId: 'test-worker' })).status, 200);

    const claim = await request('/api/worker-fleet/claim', { workerId: 'test-worker' });
    assert.equal(claim.status, 200);
    assert.equal(claim.body.task.taskId, taskId);
    assert.equal(claim.body.task.goal, 'Execute an approved evidence review.');
    assert.equal(typeof claim.body.leaseToken, 'string');
    assert.equal(claim.body.task.fenceGeneration, 1);
    assert.equal(claim.body.task.lease.fenceGeneration, 1);

    const snapshot = await request('/api/worker-fleet/snapshot', undefined, 'GET');
    assert.equal(snapshot.body.counts.activeWorkers, 1);
    assert.equal(JSON.stringify(snapshot.body).includes(claim.body.leaseToken), false);
    assert.equal(JSON.stringify(snapshot.body).includes('Execute an approved evidence review.'), false);
    const snapshotTask = snapshot.body.tasks.find(task => task.taskId === taskId);
    assert.equal(snapshotTask.traceId, proposed.body.task.traceId);
    assert.equal(snapshotTask.correlationId, 'incident-42');

    const staleHeartbeat = await request('/api/worker-fleet/heartbeat', {
      workerId: 'test-worker', taskId, leaseToken: claim.body.leaseToken, fenceGeneration: 0
    });
    assert.equal(staleHeartbeat.status, 409);
    assert.equal(staleHeartbeat.body.error, 'lease_invalid_or_expired');

    const heartbeat = await request('/api/worker-fleet/heartbeat', {
      workerId: 'test-worker', taskId, leaseToken: claim.body.leaseToken,
      fenceGeneration: claim.body.task.fenceGeneration
    });
    assert.equal(heartbeat.status, 200);

    const completed = await request('/api/worker-fleet/complete', {
      workerId: 'test-worker', taskId, leaseToken: claim.body.leaseToken,
      fenceGeneration: claim.body.task.fenceGeneration,
      outputSha256: sha('verified output'), evidenceRef: 'run-artifacts/test.json'
    });
    assert.equal(completed.status, 200);
    assert.equal(completed.body.task.status, 'completed');
    const final = await request('/api/worker-fleet/snapshot', undefined, 'GET');
    assert.equal(final.body.counts.activeWorkers, 0);
    assert.equal(final.body.counts.completedTasks, 1);
    assert.equal(final.body.eventCount >= 5, true);
  });
});

test('mutating worker API fails closed when bearer authentication is not configured', async () => {
  await withApp(async ({ request }) => {
    const result = await request('/api/worker-fleet/register', { workerId: 'unauth-worker', role: 'worker' }, 'POST', false);
    assert.equal(result.status, 503);
    assert.equal(result.body.error, 'worker_fleet_bearer_token_not_configured');
  }, { apiToken: '' });
});

test('worker fleet API maps invalid fields, unknown workers, and lease conflicts to stable HTTP statuses', async () => {
  await withApp(async ({ request }) => {
    const invalid = await request('/api/worker-fleet/register', {
      workerId: '../invalid-worker', role: 'reviewer', backend: 'test'
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error, 'worker_id_invalid');

    const unknown = await request('/api/worker-fleet/claim', { workerId: 'missing-worker' });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.error, 'worker_not_registered');

    await request('/api/worker-fleet/register', {
      workerId: 'contract-worker', role: 'reviewer', backend: 'test'
    });
    const conflict = await request('/api/worker-fleet/heartbeat', {
      workerId: 'contract-worker', taskId: 'missing-task', leaseToken: 'x'.repeat(48), fenceGeneration: 1
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error, 'lease_invalid_or_expired');
  });
});
