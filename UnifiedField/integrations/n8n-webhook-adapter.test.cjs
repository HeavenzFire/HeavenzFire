'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const {
  ROUTE,
  createFileIdempotencyStore,
  startN8nWebhookServer
} = require('./n8n-webhook-adapter.cjs');

const TOKEN = 'test-token-' + 'x'.repeat(40);

function event(overrides = {}) {
  return Object.assign({
    schema: 'heavenzfire.n8n-event.v1',
    event_id: 'evt-001',
    idempotency_key: 'idem-001',
    task: { intent: 'Run the repository unit tests', source: 'n8n-ci', risk_class: 'LOW', scope: ['UnifiedField/integrations'], budget: { tokens: 1000, time_ms: 15000, retries: 1 } }
  }, overrides);
}

function post(address, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const req = http.request({
      host: address.address,
      port: address.port,
      path: ROUTE,
      method: 'POST',
      headers: Object.assign({ 'content-type': 'application/json', 'content-length': payload.length }, headers)
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        let parsed;
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { parsed = null; }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('error', reject);
    req.end(payload);
  });
}

async function fixture(t, onTask = async () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-n8n-'));
  const started = await startN8nWebhookServer({
    host: '127.0.0.1',
    port: 0,
    token: TOKEN,
    idempotencyStore: createFileIdempotencyStore(path.join(dir, 'idempotency')),
    onTask,
    now: () => '2026-12-13T00:00:00.000Z',
    initialLogicalTick: 6
  });
  t.after(async () => {
    await started.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return started.address;
}

test('authenticated event becomes a normalized HeavenzFire packet', async t => {
  let packet;
  const address = await fixture(t, async value => { packet = value; });
  const result = await post(address, event(), { authorization: 'Bearer ' + TOKEN });
  assert.equal(result.status, 202);
  assert.equal(result.body.accepted, true);
  assert.equal(packet.schema, 'heavenzfire.packet.v1');
  assert.equal(packet.phase, 'INGEST');
  assert.equal(packet.logical_tick, 7);
  assert.equal(packet.provenance.source, 'n8n');
  assert.match(packet.input_hashes[0], /^sha256:[a-f0-9]{64}$/);
  assert.equal(packet.budget.tokens, 1000);
  assert.equal(packet.risk_class, 'LOW');
  assert.deepEqual(packet.scope, ['UnifiedField/integrations']);
});

test('missing or incorrect bearer token is rejected', async t => {
  const address = await fixture(t);
  assert.equal((await post(address, event())).status, 401);
  assert.equal((await post(address, event(), { authorization: 'Bearer wrong' })).status, 401);
});

test('same idempotency key and payload is not handed off twice', async t => {
  let calls = 0;
  const address = await fixture(t, async () => { calls++; });
  const headers = { authorization: 'Bearer ' + TOKEN };
  assert.equal((await post(address, event(), headers)).status, 202);
  const duplicate = await post(address, event(), headers);
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.duplicate, true);
  assert.equal(calls, 1);
});

test('same idempotency key with different payload is a conflict', async t => {
  let calls = 0;
  const address = await fixture(t, async () => { calls++; });
  const headers = { authorization: 'Bearer ' + TOKEN };
  assert.equal((await post(address, event(), headers)).status, 202);
  const changed = event({ task: { intent: 'Delete all files' } });
  const conflict = await post(address, changed, headers);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error, 'idempotency_key_payload_conflict');
  assert.equal(calls, 1);
});

test('unknown fields and unsafe command-shaped payloads are rejected', async t => {
  const address = await fixture(t);
  const headers = { authorization: 'Bearer ' + TOKEN };
  assert.equal((await post(address, Object.assign(event(), { command: 'whoami' }), headers)).status, 400);
  assert.equal((await post(address, Object.assign(event(), { task: { intent: 'inspect', shell: 'rm -rf /' } }), headers)).status, 400);
});

test('invalid budget and malformed JSON are rejected', async t => {
  const address = await fixture(t);
  const headers = { authorization: 'Bearer ' + TOKEN };
  assert.equal((await post(address, event({ task: { intent: 'test', budget: { retries: 99 } } }), headers)).status, 400);
  assert.equal((await post(address, '{not-json', headers)).status, 400);
});


test('canonical journal task ID is returned and preserved for duplicate delivery', async t => {
  const address = await fixture(t, async () => ({ task: { task_id: 'canonical-task-uuid' } }));
  const headers = { authorization: 'Bearer ' + TOKEN };
  const first = await post(address, event(), headers);
  assert.equal(first.status, 202);
  assert.equal(first.body.task_id, 'canonical-task-uuid');
  const duplicate = await post(address, event(), headers);
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.task_id, 'canonical-task-uuid');
});

test('oversized request receives a 413 response without aborting the connection', async t => {
  const address = await fixture(t);
  const result = await post(address, 'x'.repeat(70 * 1024), { authorization: 'Bearer ' + TOKEN });
  assert.equal(result.status, 413);
  assert.equal(result.body.error, 'request_body_too_large');
});

test('Windows absolute and parent-traversal scopes are rejected', async t => {
  const address = await fixture(t);
  const headers = { authorization: 'Bearer ' + TOKEN };
  assert.equal((await post(address, event({ task: { intent: 'inspect', scope: ['C:\\\\Windows'] } }), headers)).status, 400);
  assert.equal((await post(address, event({ task: { intent: 'inspect', scope: ['../outside'] } }), headers)).status, 400);
});

test('handoff failure is recorded and duplicate delivery requires reconciliation', async t => {
  const address = await fixture(t, async () => { throw new Error('downstream unavailable'); });
  const headers = { authorization: 'Bearer ' + TOKEN };
  const first = await post(address, event(), headers);
  assert.equal(first.status, 503);
  const second = await post(address, event(), headers);
  assert.equal(second.status, 409);
  assert.equal(second.body.error, 'event_requires_reconciliation');
});

test('remote binding requires explicit trusted-proxy approval', async () => {
  assert.throws(() => startN8nWebhookServer({
    host: '0.0.0.0', port: 0, token: TOKEN,
    idempotencyStore: { reserve() {}, setStatus() {} }, onTask: async () => {}
  }), /remote_binding_requires_explicit_trusted_proxy_approval/);
});
