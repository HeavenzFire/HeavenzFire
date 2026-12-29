'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEdgeHandler } = require('./edge-contract.cjs');

const TOKEN = 'test-only-edge-token';
const auth = { authorization: `Bearer ${TOKEN}` };
const make = (options = {}) => createEdgeHandler({
  token: TOKEN,
  readStatus: async () => ({ state: 'idle', activeJobs: 0 }),
  readJob: async (id) => id === 'job-17' ? ({ id, state: 'completed' }) : null,
  ...options,
});
const request = (path, method = 'GET', headers = {}) =>
  new Request(`https://edge.invalid${path}`, { method, headers });

test('GET /health is public and returns only minimal health', async () => {
  const response = await make()(request('/health'));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('GET /v1/status requires bearer authentication', async () => {
  const handler = make();
  assert.equal((await handler(request('/v1/status'))).status, 401);
  const response = await handler(request('/v1/status', 'GET', auth));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, data: { state: 'idle', activeJobs: 0 } });
});

test('GET /v1/jobs/:id requires authentication and performs a read only lookup', async () => {
  let lookups = 0;
  const handler = make({ readJob: async (id) => { lookups += 1; return { id, state: 'queued' }; } });
  assert.equal((await handler(request('/v1/jobs/job-17'))).status, 401);
  assert.equal(lookups, 0);
  const response = await handler(request('/v1/jobs/job-17', 'GET', auth));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, data: { id: 'job-17', state: 'queued' } });
  assert.equal(lookups, 1);
});

test('unknown jobs return 404 without creating work', async () => {
  const response = await make()(request('/v1/jobs/missing', 'GET', auth));
  assert.equal(response.status, 404);
});

test('POST /v1/jobs rejects unauthenticated callers', async () => {
  const response = await make()(request('/v1/jobs', 'POST'));
  assert.equal(response.status, 401);
});

test('authenticated POST /v1/jobs is explicitly rejected until ZDH dispatch exists', async () => {
  const response = await make()(request('/v1/jobs', 'POST', auth));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: 'zdh_dispatch_not_connected',
    accepted: false,
    execution_started: false,
  });
});

test('unsupported methods and arbitrary paths cannot invoke readers', async () => {
  let reads = 0;
  const handler = make({ readStatus: async () => { reads += 1; return {}; } });
  assert.equal((await handler(request('/v1/status', 'POST', auth))).status, 405);
  assert.equal((await handler(request('/admin/exec', 'GET', auth))).status, 404);
  assert.equal((await handler(request('/v1/jobs/../../etc/passwd', 'GET', auth))).status, 404);
  assert.equal(reads, 0);
});

test('missing read implementations fail closed', async () => {
  const handler = createEdgeHandler({ token: TOKEN });
  assert.equal((await handler(request('/v1/status', 'GET', auth))).status, 503);
  assert.equal((await handler(request('/v1/jobs/job-17', 'GET', auth))).status, 503);
});

test('reader failures do not expose exception details', async () => {
  const handler = make({ readStatus: async () => { throw new Error('private detail'); } });
  const response = await handler(request('/v1/status', 'GET', auth));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'read_failed' });
});

test('authenticated dispatch validates a closed payload and requires a real start acknowledgement', async () => {
  const payload = {
    jobId: 'job-18',
    idempotencyKey: 'idem-18',
    sourceSha: 'a'.repeat(40),
    goal: 'Run one sequential local inference'
  };
  let received;
  const handler = make({
    dispatchJob: async value => {
      received = value;
      return { started: true, runId: 'zdh-run-18', startedAt: '2026-12-28T20:00:00.000Z' };
    }
  });
  const response = await handler(new Request('https://edge.invalid/v1/jobs', {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  }));
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), {
    ok: true, accepted: true, execution_started: true,
    jobId: 'job-18', runId: 'zdh-run-18', startedAt: '2026-12-28T20:00:00.000Z'
  });
  assert.equal(received.sourceSha, payload.sourceSha);
  assert.equal(received.idempotencyKey, payload.idempotencyKey);
});

test('edge dispatch does not call adapter for malformed or extended payloads', async () => {
  let calls = 0;
  const handler = make({ dispatchJob: async () => { calls += 1; return { started: true, runId: 'r', startedAt: '2026-12-28T20:00:00Z' }; } });
  const response = await handler(new Request('https://edge.invalid/v1/jobs', {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ jobId: 'j', idempotencyKey: 'i', sourceSha: 'a'.repeat(40), goal: 'go', command: 'arbitrary' })
  }));
  assert.equal(response.status, 400);
  assert.equal(calls, 0);
});

test('edge dispatch fails closed unless the adapter confirms execution has started', async () => {
  const handler = make({ dispatchJob: async () => ({ accepted: true, started: false }) });
  const response = await handler(new Request('https://edge.invalid/v1/jobs', {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ jobId: 'j', idempotencyKey: 'i', sourceSha: 'b'.repeat(40), goal: 'go' })
  }));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: 'zdh_start_not_confirmed', accepted: false, execution_started: false
  });
});
