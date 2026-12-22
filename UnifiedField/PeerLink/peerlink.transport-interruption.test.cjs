'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { createPeerLinkHub } = require('./peerlink-hub.cjs');

const TOKEN = 'peerlink-tcp-interruption-test-' + 'x'.repeat(40);

function request(base, route, bearer, body, method = 'POST') {
  return fetch(new URL(route, base), {
    method,
    headers: {
      authorization: 'Bearer ' + bearer,
      ...(body ? { 'content-type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

async function register(base, peerId, nonce) {
  const response = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 2,
    peer_id: peerId,
    client_nonce: nonce.repeat(32),
    capabilities: ['inference.chat']
  });
  assert.equal(response.status, 200);
  return (await response.json()).session_token;
}

async function createCutAfterPollProxy(targetPort) {
  let interruptedResolve;
  const interrupted = new Promise(resolve => { interruptedResolve = resolve; });
  const server = net.createServer(client => {
    const upstream = net.createConnection({ host: '127.0.0.1', port: targetPort });
    let requestPrefix = '';
    let isPoll = false;
    let cut = false;

    client.on('data', chunk => {
      if (!isPoll) {
        requestPrefix += chunk.toString('latin1');
        const firstLine = requestPrefix.split('\r\n', 1)[0];
        if (firstLine === 'POST /v1/peers/poll HTTP/1.1') isPoll = true;
        if (requestPrefix.length > 4096) requestPrefix = requestPrefix.slice(-1024);
      }
      if (!upstream.destroyed) upstream.write(chunk);
    });

    upstream.on('data', chunk => {
      if (isPoll && !cut) {
        // The coordinator emits this response only after appending the claim.
        // Drop it to create an ambiguous client outcome: committed server-side,
        // disconnected before the worker receives its lease token.
        cut = true;
        interruptedResolve();
        client.destroy();
        upstream.destroy();
        return;
      }
      if (!client.destroyed) client.write(chunk);
    });

    client.on('error', () => upstream.destroy());
    upstream.on('error', () => client.destroy());
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    base: 'http://127.0.0.1:' + server.address().port + '/',
    interrupted,
    close: () => new Promise(resolve => server.close(() => resolve()))
  };
}

test('TCP response loss after a durable claim is recovered by lease expiry and fencing', async t => {
  let clock = 1800000000000;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'peerlink-tcp-cut-'));
  const journalPath = path.join(directory, 'events.jsonl');
  const hub = createPeerLinkHub({
    token: TOKEN,
    host: '127.0.0.1',
    port: 0,
    journalPath,
    leaseMs: 10000,
    now: () => clock
  });
  const address = await hub.listen();
  const base = 'http://127.0.0.1:' + address.port + '/';
  let proxy;
  t.after(async () => {
    if (proxy) await proxy.close().catch(() => {});
    await hub.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const sessionA = await register(base, 'tcp-cut-worker-a', 'A');
  const sessionB = await register(base, 'tcp-cut-worker-b', 'B');

  const queued = await request(base, '/v1/tasks', TOKEN, {
    task: {
      task_id: 'tcp-response-loss-task',
      idempotency_key: 'tcp-response-loss-idem-01',
      type: 'inference.chat',
      payload: {
        model: 'tcp-cut-test-model',
        messages: [{ role: 'user', content: 'recover an ambiguous poll outcome' }]
      }
    }
  });
  assert.equal(queued.status, 202);

  proxy = await createCutAfterPollProxy(address.port);
  await assert.rejects(() => request(proxy.base, '/v1/peers/poll', sessionA, {
    peer_id: 'tcp-cut-worker-a'
  }));
  await proxy.interrupted;

  const journalAfterCut = fs.readFileSync(journalPath, 'utf8');
  assert.match(journalAfterCut, /"kind":"task_claimed".*"peer_id":"tcp-cut-worker-a".*"fence_token":1/);

  const beforeExpiry = await request(base, '/v1/peers/poll', sessionB, {
    peer_id: 'tcp-cut-worker-b'
  });
  assert.equal(beforeExpiry.status, 200);
  assert.equal((await beforeExpiry.json()).task, null);

  // The client never received the claim response. The coordinator's lease
  // remains authoritative until it expires; do not reassign it prematurely.
  clock += 10001;
  const reclaimed = await request(base, '/v1/peers/poll', sessionB, {
    peer_id: 'tcp-cut-worker-b'
  });
  assert.equal(reclaimed.status, 200);
  const claimB = await reclaimed.json();
  assert.equal(claimB.task.task_id, 'tcp-response-loss-task');
  assert.equal(claimB.fence_token, 2);

  const staleA = await request(base, '/v1/peers/result', sessionA, {
    peer_id: 'tcp-cut-worker-a',
    task_id: 'tcp-response-loss-task',
    fence_token: 1,
    ok: true,
    result: { response: 'stale result must not commit' }
  });
  assert.equal(staleA.status, 409);
  assert.equal((await staleA.json()).error, 'task_lease_not_owned');

  const acceptedB = await request(base, '/v1/peers/result', sessionB, {
    peer_id: 'tcp-cut-worker-b',
    task_id: 'tcp-response-loss-task',
    fence_token: claimB.fence_token,
    ok: true,
    result: { response: 'recovered after TCP response loss' }
  });
  assert.equal(acceptedB.status, 200);

  const finalResponse = await request(base, '/v1/tasks/tcp-response-loss-task', TOKEN, null, 'GET');
  assert.equal(finalResponse.status, 200);
  const finalTask = (await finalResponse.json()).task;
  assert.equal(finalTask.status, 'COMPLETED');
  assert.equal(finalTask.peer_id, 'tcp-cut-worker-b');
  assert.equal(finalTask.fence_token, 2);
  assert.equal(finalTask.result.response, 'recovered after TCP response loss');

  const finalJournal = fs.readFileSync(journalPath, 'utf8');
  assert.match(finalJournal, /"kind":"task_requeued".*"reason":"lease_expired"/);
  assert.match(finalJournal, /"kind":"task_claimed".*"peer_id":"tcp-cut-worker-b".*"fence_token":2/);
});
