'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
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


test('hard coordinator process restart restores a leased task and rejects the old worker session', async t => {
  const { spawn } = require('node:child_process');
  const { once } = require('node:events');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'peerlink-process-restart-'));
  const journalPath = path.join(directory, 'events.jsonl');
  const childSource = [
    "'use strict';",
    "const { createPeerLinkHub } = require('./UnifiedField/PeerLink/peerlink-hub.cjs');",
    "const hub = createPeerLinkHub({ token: process.env.PEERLINK_TEST_TOKEN, host: '127.0.0.1', port: 0, journalPath: process.env.PEERLINK_TEST_JOURNAL });",
    "hub.listen().then(address => process.stdout.write(JSON.stringify({ event: 'ready', port: address.port }) + '\\n')).catch(error => { process.stderr.write(error.stack + '\\n'); process.exit(1); });"
  ].join('\n');

  async function startCoordinator() {
    const child = spawn(process.execPath, ['-e', childSource], {
      cwd: process.cwd(),
      env: { ...process.env, PEERLINK_TEST_TOKEN: CONTROLLER_TOKEN, PEERLINK_TEST_JOURNAL: journalPath },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    const ready = new Promise((resolve, reject) => {
      const onData = chunk => {
        stdout += chunk;
        const line = stdout.split(/\\r?\\n/).find(value => value.trim());
        if (!line) return;
        try {
          const message = JSON.parse(line);
          if (message.event === 'ready') {
            child.stdout.off('data', onData);
            resolve({ child, base: 'http://127.0.0.1:' + message.port + '/' });
          }
        } catch { /* wait for the complete readiness line */ }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', chunk => { stderr += chunk; });
      child.once('error', reject);
      child.once('exit', (code, signal) => reject(new Error('coordinator exited before readiness: ' + code + '/' + signal + ' ' + stderr)));
    });
    return ready;
  }

  let coordinator = await startCoordinator();
  t.after(async () => {
    if (coordinator?.child.exitCode === null && coordinator?.child.signalCode === null) {
      coordinator.child.kill();
      await once(coordinator.child, 'exit');
    }
    fs.rmSync(directory, { recursive: true, force: true });
  });

  async function register(base, peerId, nonce) {
    const response = await request(base, '/v1/peers/register', CONTROLLER_TOKEN, {
      protocol_version: 2,
      peer_id: peerId,
      client_nonce: nonce.repeat(32),
      capabilities: ['inference.chat'],
      resources: {
        cpu_count: 2,
        total_memory_bytes: 4 * 1024 * 1024 * 1024,
        available_memory_bytes: 2 * 1024 * 1024 * 1024,
        backend_slots: 1,
        active_workers: 0
      }
    });
    assert.equal(response.status, 200);
    return (await response.json()).session_token;
  }

  const oldSession = await register(coordinator.base, 'process-restart-worker-a', 'C');
  const queued = await request(coordinator.base, '/v1/tasks', CONTROLLER_TOKEN, {
    task: {
      task_id: 'process-restart-task',
      idempotency_key: 'process-restart-idem-0001',
      type: 'inference.chat',
      payload: { model: 'restart-test-model', messages: [{ role: 'user', content: 'recover after coordinator process loss' }] }
    }
  });
  assert.equal(queued.status, 202);

  const firstClaimResponse = await request(coordinator.base, '/v1/peers/poll', oldSession, {
    peer_id: 'process-restart-worker-a'
  });
  assert.equal(firstClaimResponse.status, 200);
  const firstClaim = await firstClaimResponse.json();
  assert.equal(firstClaim.fence_token, 1);

  // Kill the coordinator process without running its graceful close path.
  const oldProcess = coordinator.child;
  oldProcess.kill('SIGKILL');
  const [exitCode, exitSignal] = await once(oldProcess, 'exit');
  assert.equal(exitSignal, 'SIGKILL');
  assert.equal(exitCode, null);

  coordinator = await startCoordinator();

  const stalePoll = await request(coordinator.base, '/v1/peers/poll', oldSession, {
    peer_id: 'process-restart-worker-a'
  });
  assert.equal(stalePoll.status, 401);
  assert.equal((await stalePoll.json()).error, 'unauthorized');

  const staleResult = await request(coordinator.base, '/v1/peers/result', oldSession, {
    peer_id: 'process-restart-worker-a',
    task_id: 'process-restart-task',
    fence_token: firstClaim.fence_token,
    ok: true,
    result: { response: 'old process session must not commit' }
  });
  assert.equal(staleResult.status, 401);

  const newSession = await register(coordinator.base, 'process-restart-worker-b', 'D');
  const secondClaimResponse = await request(coordinator.base, '/v1/peers/poll', newSession, {
    peer_id: 'process-restart-worker-b'
  });
  assert.equal(secondClaimResponse.status, 200);
  const secondClaim = await secondClaimResponse.json();
  assert.equal(secondClaim.task.task_id, 'process-restart-task');
  assert.equal(secondClaim.fence_token, 2);

  const committed = await request(coordinator.base, '/v1/peers/result', newSession, {
    peer_id: 'process-restart-worker-b',
    task_id: 'process-restart-task',
    fence_token: secondClaim.fence_token,
    ok: true,
    result: { response: 'recovered and committed by the new coordinator session' }
  });
  assert.equal(committed.status, 200);

  const statusResponse = await request(coordinator.base, '/v1/tasks/process-restart-task', CONTROLLER_TOKEN, null, 'GET');
  assert.equal(statusResponse.status, 200);
  const task = (await statusResponse.json()).task;
  assert.equal(task.status, 'COMPLETED');
  assert.equal(task.peer_id, 'process-restart-worker-b');
  assert.equal(task.fence_token, 2);
  assert.equal(task.result.response, 'recovered and committed by the new coordinator session');
});


test('TCP transport cut drops the worker connection and permits fenced lease recovery', async t => {
  let clock = 1800000004000;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'peerlink-tcp-cut-'));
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
  const hubBase = 'http://127.0.0.1:' + address.port + '/';
  const sockets = new Set();
  const proxy = net.createServer(client => {
    sockets.add(client);
    client.once('close', () => sockets.delete(client));
    const upstream = net.createConnection({ host: '127.0.0.1', port: address.port });
    sockets.add(upstream);
    upstream.once('close', () => sockets.delete(upstream));
    client.pipe(upstream);
    upstream.pipe(client);
    client.once('error', () => upstream.destroy());
    upstream.once('error', () => client.destroy());
  });
  await new Promise((resolve, reject) => {
    proxy.once('error', reject);
    proxy.listen(0, '127.0.0.1', resolve);
  });
  const proxyBase = 'http://127.0.0.1:' + proxy.address().port + '/';

  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    if (proxy.listening) await new Promise(resolve => proxy.close(resolve));
    await hub.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const registration = await request(proxyBase, '/v1/peers/register', CONTROLLER_TOKEN, {
    protocol_version: 2,
    peer_id: 'tcp-cut-worker-a',
    client_nonce: 'E'.repeat(32),
    capabilities: ['inference.chat'],
    resources: {
      cpu_count: 2,
      total_memory_bytes: 4 * 1024 * 1024 * 1024,
      available_memory_bytes: 2 * 1024 * 1024 * 1024,
      backend_slots: 1,
      active_workers: 0
    }
  });
  assert.equal(registration.status, 200);
  const sessionA = (await registration.json()).session_token;

  const queued = await request(hubBase, '/v1/tasks', CONTROLLER_TOKEN, {
    task: {
      task_id: 'tcp-cut-recovery-task',
      idempotency_key: 'tcp-cut-recovery-idem-0001',
      type: 'inference.chat',
      payload: { model: 'tcp-cut-model', messages: [{ role: 'user', content: 'recover after TCP transport cut' }] }
    }
  });
  assert.equal(queued.status, 202);

  const claimResponse = await request(proxyBase, '/v1/peers/poll', sessionA, {
    peer_id: 'tcp-cut-worker-a'
  });
  assert.equal(claimResponse.status, 200);
  const claim = await claimResponse.json();
  assert.equal(claim.fence_token, 1);

  // Tear down both sides of every proxied TCP connection, then stop accepting
  // new connections. This is a real loopback TCP disconnect, not a fake clock
  // alone; the injected clock below controls lease-expiry deterministically.
  for (const socket of sockets) socket.destroy();
  await new Promise(resolve => proxy.close(resolve));

  await assert.rejects(
    fetch(new URL('/v1/peers/heartbeat', proxyBase), {
      method: 'POST',
      headers: { authorization: 'Bearer ' + sessionA, 'content-type': 'application/json' },
      body: JSON.stringify({ peer_id: 'tcp-cut-worker-a' })
    }),
    error => ['ECONNREFUSED', 'ECONNRESET', 'TypeError'].includes(error.code) || error.name === 'TypeError'
  );

  clock += 10001;
  const registrationB = await request(hubBase, '/v1/peers/register', CONTROLLER_TOKEN, {
    protocol_version: 2,
    peer_id: 'tcp-cut-worker-b',
    client_nonce: 'F'.repeat(32),
    capabilities: ['inference.chat'],
    resources: {
      cpu_count: 2,
      total_memory_bytes: 4 * 1024 * 1024 * 1024,
      available_memory_bytes: 2 * 1024 * 1024 * 1024,
      backend_slots: 1,
      active_workers: 0
    }
  });
  assert.equal(registrationB.status, 200);
  const sessionB = (await registrationB.json()).session_token;

  const recoveredResponse = await request(hubBase, '/v1/peers/poll', sessionB, {
    peer_id: 'tcp-cut-worker-b'
  });
  assert.equal(recoveredResponse.status, 200);
  const recovered = await recoveredResponse.json();
  assert.equal(recovered.task.task_id, 'tcp-cut-recovery-task');
  assert.equal(recovered.fence_token, 2);

  const staleCommit = await request(hubBase, '/v1/peers/result', sessionA, {
    peer_id: 'tcp-cut-worker-a',
    task_id: 'tcp-cut-recovery-task',
    fence_token: claim.fence_token,
    ok: true,
    result: { response: 'stale worker must not commit after TCP disconnect' }
  });
  assert.equal(staleCommit.status, 409);
  assert.equal((await staleCommit.json()).error, 'task_lease_not_owned');

  const committed = await request(hubBase, '/v1/peers/result', sessionB, {
    peer_id: 'tcp-cut-worker-b',
    task_id: 'tcp-cut-recovery-task',
    fence_token: recovered.fence_token,
    ok: true,
    result: { response: 'recovered after loopback TCP disconnect' }
  });
  assert.equal(committed.status, 200);

  const duplicateCommit = await request(hubBase, '/v1/peers/result', sessionB, {
    peer_id: 'tcp-cut-worker-b',
    task_id: 'tcp-cut-recovery-task',
    fence_token: recovered.fence_token,
    ok: true,
    result: { response: 'duplicate completion must be rejected' }
  });
  assert.equal(duplicateCommit.status, 409);

  const statusResponse = await request(hubBase, '/v1/tasks/tcp-cut-recovery-task', CONTROLLER_TOKEN, null, 'GET');
  assert.equal(statusResponse.status, 200);
  const task = (await statusResponse.json()).task;
  assert.equal(task.status, 'COMPLETED');
  assert.equal(task.peer_id, 'tcp-cut-worker-b');
  assert.equal(task.fence_token, 2);
  assert.equal(task.result.response, 'recovered after loopback TCP disconnect');
});
