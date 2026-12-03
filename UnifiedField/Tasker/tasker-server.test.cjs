'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createTaskerServer } = require('./tasker-server.cjs');

async function withServer(options, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-tasker-server-'));
  const app = createTaskerServer({
    port: 0,
    apiToken: 'test-tasker-api-token-123456789012',
    ledgerPath: path.join(dir, 'jobs.jsonl'),
    handlers: { 'test.echo': async payload => ({ echoed: payload.value }) },
    ...options
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + app.server.address().port;
  try { await fn(base, app); }
  finally {
    await app.tasker.stop();
    await new Promise(resolve => app.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('Tasker HTTP service is loopback-only and requires a long bearer token', () => {
  assert.throws(() => createTaskerServer({ host: '0.0.0.0', apiToken: 'x'.repeat(40) }), /tasker_must_bind_loopback/);
  assert.throws(() => createTaskerServer({ apiToken: 'short' }), /tasker_api_token_must_be_at_least_32_characters/);
});

test('health is public but task management requires bearer authentication', async () => {
  await withServer({}, async base => {
    const health = await fetch(base + '/health');
    assert.equal(health.status, 200);
    assert.equal((await health.json()).service, 'heavenzfire-tasker');

    const denied = await fetch(base + '/api/jobs');
    assert.equal(denied.status, 401);
    assert.equal((await denied.json()).error, 'unauthorized');
  });
});

test('authenticated API creates, lists, reads, runs, and cancels registered-handler jobs', async () => {
  const token = 'test-tasker-api-token-123456789012';
  await withServer({}, async base => {
    const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
    const created = await fetch(base + '/api/jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'API integration test',
        handler: 'test.echo',
        payload: { value: 'ok' },
        schedule: { kind: 'once', runAt: new Date(Date.now() + 60000).toISOString() }
      })
    });
    assert.equal(created.status, 201);
    const job = (await created.json()).job;
    assert.equal(job.state, 'scheduled');

    const listed = await fetch(base + '/api/jobs', { headers });
    assert.equal((await listed.json()).jobs.length, 1);

    const read = await fetch(base + '/api/jobs/' + job.id, { headers });
    assert.equal((await read.json()).job.id, job.id);

    const ran = await fetch(base + '/api/jobs/' + job.id + '/run-now', { method: 'POST', headers });
    const completed = (await ran.json()).job;
    assert.equal(completed.state, 'completed');
    assert.equal(completed.lastResult.echoed, 'ok');
  });
});

test('API never accepts unregistered handlers or exposes its bearer token', async () => {
  const token = 'test-tasker-api-token-123456789012';
  await withServer({}, async base => {
    const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
    const response = await fetch(base + '/api/jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Not allowed',
        handler: 'shell.exec',
        payload: { command: 'whoami' },
        schedule: { kind: 'interval', intervalMs: 60000 }
      })
    });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.match(body.error, /handler_not_registered/);
    assert.equal(JSON.stringify(body).includes(token), false);
  });
});

test('worker protocol exposes authenticated registration, lease claim, and execution receipts', async () => {
  const token = 'test-tasker-api-token-123456789012';
  await withServer({ workerTaskTypes: ['test.echo'] }, async base => {
    const admin = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
    const registeredResponse = await fetch(base + '/api/workers/register', {
      method: 'POST', headers: admin,
      body: JSON.stringify({ name: 'local-test-worker', capabilities: ['test.echo'] })
    });
    assert.equal(registeredResponse.status, 201);
    const registered = await registeredResponse.json();
    const workerId = registered.worker.id;
    const workerHeaders = { authorization: 'Bearer ' + registered.token, 'content-type': 'application/json' };

    const unauthenticated = await fetch(base + '/api/workers/' + workerId + '/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(unauthenticated.status, 401);

    const queued = await fetch(base + '/api/worker-tasks', {
      method: 'POST', headers: admin,
      body: JSON.stringify({ type: 'test.echo', payload: { message: 'protocol-test' } })
    });
    assert.equal(queued.status, 201);
    const queuedTask = (await queued.json()).task;

    const heartbeat = await fetch(base + '/api/workers/' + workerId + '/heartbeat', { method: 'POST', headers: workerHeaders, body: '{}' });
    assert.equal(heartbeat.status, 200);
    const claimResponse = await fetch(base + '/api/workers/' + workerId + '/claim', { method: 'POST', headers: workerHeaders, body: JSON.stringify({ leaseMs: 5000 }) });
    assert.equal(claimResponse.status, 200);
    const assignment = (await claimResponse.json()).assignment;
    assert.equal(assignment.task.id, queuedTask.id);

    const receipt = await fetch(base + '/api/workers/' + workerId + '/receipts', {
      method: 'POST', headers: workerHeaders,
      body: JSON.stringify({ leaseId: assignment.lease.id, status: 'succeeded', result: { accepted: true } })
    });
    assert.equal(receipt.status, 200);
    assert.equal((await receipt.json()).task.state, 'completed');
    const audit = await fetch(base + '/api/worker-audit', { headers: admin });
    assert.ok((await audit.json()).events.some(event => event.type === 'worker_receipt_accepted'));
  });
});
