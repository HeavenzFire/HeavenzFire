'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPeerLinkHub } = require('./peerlink-hub.cjs');

const CONTROLLER_TOKEN = 'peerlink-two-node-failure-test-' + 'x'.repeat(40);

async function request(base, route, token, body, method = 'POST') {
  return fetch(new URL(route, base), {
    method,
    headers: {
      authorization: 'Bearer ' + token,
      ...(body ? { 'content-type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

test('two-node failure injection: disconnected lease is reassigned and only the new owner commits', async t => {
  let clock = 1800000003000;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'peerlink-two-node-failure-'));
  const journalPath = path.join(directory, 'events.jsonl');
  const hub = createPeerLinkHub({
    token: CONTROLLER_TOKEN,
    host: '127.0.0.1',
    port: 0,
    journalPath,
    leaseMs: 10000,
    now: () => clock
  });
  const address = await hub.listen();
  const base = 'http://127.0.0.1:' + address.port + '/';
  t.after(async () => {
    await hub.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  async function register(peerId, nonce) {
    const response = await request(base, '/v1/peers/register', CONTROLLER_TOKEN, {
      protocol_version: 2,
      peer_id: peerId,
      client_nonce: nonce.repeat(32),
      capabilities: ['inference.chat'],
      resources: {
        cpu_count: 4,
        total_memory_bytes: 8 * 1024 * 1024 * 1024,
        available_memory_bytes: 4 * 1024 * 1024 * 1024,
        backend_slots: 1,
        active_workers: 0
      }
    });
    assert.equal(response.status, 200);
    return (await response.json()).session_token;
  }

  const nodeA = { peerId: 'failure-worker-a', session: await register('failure-worker-a', 'A') };
  const nodeB = { peerId: 'failure-worker-b', session: await register('failure-worker-b', 'B') };

  const queued = await request(base, '/v1/tasks', CONTROLLER_TOKEN, {
    task: {
      task_id: 'two-node-failure-task',
      idempotency_key: 'two-node-failure-idem-0001',
      type: 'inference.chat',
      payload: {
        model: 'test-model',
        messages: [{ role: 'user', content: 'exercise node loss and fenced reassignment' }]
      }
    }
  });
  assert.equal(queued.status, 202);

  const claimAResponse = await request(base, '/v1/peers/poll', nodeA.session, { peer_id: nodeA.peerId });
  assert.equal(claimAResponse.status, 200);
  const claimA = await claimAResponse.json();
  assert.equal(claimA.task.task_id, 'two-node-failure-task');
  assert.equal(claimA.fence_token, 1);

  // Failure injection: node A stops heartbeating and the fake clock advances
  // beyond both its lease and the node-online heartbeat window.
  clock += 45001;

  const claimBResponse = await request(base, '/v1/peers/poll', nodeB.session, { peer_id: nodeB.peerId });
  assert.equal(claimBResponse.status, 200);
  const claimB = await claimBResponse.json();
  assert.equal(claimB.task.task_id, 'two-node-failure-task');
  assert.equal(claimB.fence_token, 2);

  const staleCommit = await request(base, '/v1/peers/result', nodeA.session, {
    peer_id: nodeA.peerId,
    task_id: 'two-node-failure-task',
    fence_token: claimA.fence_token,
    ok: true,
    result: { response: 'must be rejected from disconnected node A' }
  });
  assert.equal(staleCommit.status, 409);
  assert.equal((await staleCommit.json()).error, 'task_lease_not_owned');

  const currentCommit = await request(base, '/v1/peers/result', nodeB.session, {
    peer_id: nodeB.peerId,
    task_id: 'two-node-failure-task',
    fence_token: claimB.fence_token,
    ok: true,
    result: { response: 'committed by current owner node B' }
  });
  assert.equal(currentCommit.status, 200);

  const duplicateCommit = await request(base, '/v1/peers/result', nodeB.session, {
    peer_id: nodeB.peerId,
    task_id: 'two-node-failure-task',
    fence_token: claimB.fence_token,
    ok: true,
    result: { response: 'duplicate completion must be rejected' }
  });
  assert.equal(duplicateCommit.status, 409);

  const statusResponse = await request(base, '/v1/tasks/two-node-failure-task', CONTROLLER_TOKEN, null, 'GET');
  assert.equal(statusResponse.status, 200);
  const status = (await statusResponse.json()).task;
  assert.equal(status.status, 'COMPLETED');
  assert.equal(status.peer_id, nodeB.peerId);
  assert.equal(status.fence_token, 2);
  assert.equal(status.result.response, 'committed by current owner node B');

  const inventoryResponse = await request(base, '/v1/admin/nodes', CONTROLLER_TOKEN, null, 'GET');
  assert.equal(inventoryResponse.status, 200);
  const inventory = (await inventoryResponse.json()).nodes;
  assert.equal(inventory.find(node => node.peer_id === nodeA.peerId).online, false);
  assert.equal(inventory.find(node => node.peer_id === nodeB.peerId).online, true);
});
