'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { createPeerLinkHub } = require('./peerlink-hub.cjs');
const { createPeerLinkAgent, validateBaseUrl } = require('./peerlink-agent.cjs');

const TOKEN = 'peerlink-test-token-' + 'x'.repeat(40);
const PEER = 'arm64-test-node';

async function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-peerlink-'));
  const journalPath = path.join(dir, 'events.jsonl');
  const hub = createPeerLinkHub({ token: TOKEN, host: '127.0.0.1', port: 0, journalPath, ...options });
  const address = await hub.listen();
  const base = 'http://127.0.0.1:' + address.port + '/';
  t.after(async () => {
    await hub.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { hub, base, journalPath, dir };
}

function request(base, route, token, body, method = 'POST') {
  return fetch(new URL(route, base), {
    method,
    headers: { authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}


test('automatic snapshot event threshold compacts before the next journal append and recovers correctly', async t => {
  const state = await setup(t, {
    snapshotPolicy: { everyEvents: 2, maxJournalBytes: 0 }
  });
  const registration = await request(state.base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: 'auto-snapshot-worker',
    client_nonce: 'S'.repeat(32), capabilities: ['inference.chat']
  });
  const worker = await registration.json();
  const task = {
    task_id: 'auto-snapshot-task', idempotency_key: 'auto-snapshot-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'automatic snapshot' }] }
  };
  assert.equal((await request(state.base, '/v1/tasks', TOKEN, { task })).status, 202);
  const claim = await (await request(state.base, '/v1/peers/poll', worker.session_token, {
    peer_id: 'auto-snapshot-worker'
  })).json();
  assert.equal(claim.task.task_id, task.task_id);

  const healthBeforeResult = await (await fetch(new URL('/health', state.base))).json();
  assert.equal(healthBeforeResult.snapshot_sequence, 0);
  assert.equal(healthBeforeResult.journal_events, 2);

  assert.equal((await request(state.base, '/v1/peers/result', worker.session_token, {
    peer_id: 'auto-snapshot-worker', task_id: task.task_id,
    fence_token: claim.fence_token, ok: true, result: { response: 'persisted' }
  })).status, 200);
  const healthAfterResult = await (await fetch(new URL('/health', state.base))).json();
  assert.equal(healthAfterResult.snapshot_sequence, 2);
  assert.equal(healthAfterResult.journal_events, 1);
  assert.equal(healthAfterResult.journal_bytes > 0, true);
  assert.equal(healthAfterResult.automatic_snapshots_total, 1);
  assert.equal(healthAfterResult.snapshot_policy_every_events, 2);

  await state.hub.close();
  const restarted = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath,
    snapshotPolicy: { everyEvents: 2, maxJournalBytes: 0 }
  });
  t.after(async () => restarted.close());
  const address = await restarted.listen();
  const recovered = await request('http://127.0.0.1:' + address.port + '/', '/v1/tasks/' + task.task_id, TOKEN, null, 'GET');
  assert.equal(recovered.status, 200);
  const recoveredBody = await recovered.json();
  assert.equal(recoveredBody.task.status, 'COMPLETED');
  assert.deepEqual(recoveredBody.task.result, { response: 'persisted' });
});

test('startup compacts an already over-threshold journal before serving requests', async t => {
  const state = await setup(t, {
    snapshotPolicy: { everyEvents: 0, maxJournalBytes: 0 }
  });
  const registration = await request(state.base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: 'startup-snapshot-worker',
    client_nonce: 'U'.repeat(32), capabilities: ['inference.chat']
  });
  const worker = await registration.json();
  const task = {
    task_id: 'startup-snapshot-task', idempotency_key: 'startup-snapshot-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'startup compaction' }] }
  };
  assert.equal((await request(state.base, '/v1/tasks', TOKEN, { task })).status, 202);
  const claim = await (await request(state.base, '/v1/peers/poll', worker.session_token, {
    peer_id: 'startup-snapshot-worker'
  })).json();
  assert.equal(claim.task.task_id, task.task_id);
  const before = await (await fetch(new URL('/health', state.base))).json();
  assert.equal(before.journal_events, 2);
  await state.hub.close();

  const restarted = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath,
    snapshotPolicy: { everyEvents: 1, maxJournalBytes: 0 }
  });
  t.after(async () => restarted.close());
  const address = await restarted.listen();
  const base = 'http://127.0.0.1:' + address.port + '/';
  const health = await (await fetch(new URL('/health', base))).json();
  assert.equal(health.snapshot_sequence, 2);
  assert.equal(health.journal_events, 0);
  assert.equal(health.automatic_snapshots_total, 1);
  const recovered = await request(base, '/v1/tasks/' + task.task_id, TOKEN, null, 'GET');
  assert.equal(recovered.status, 200);
  assert.equal((await recovered.json()).task.status, 'QUEUED');
});

test('automatic snapshot byte threshold compacts journal before appending', async t => {
  const { base } = await setup(t, {
    snapshotPolicy: { everyEvents: 0, maxJournalBytes: 1 }
  });
  const registration = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: 'auto-snapshot-byte-worker',
    client_nonce: 'B'.repeat(32), capabilities: ['inference.chat']
  });
  const worker = await registration.json();
  const task = {
    task_id: 'auto-snapshot-byte-task', idempotency_key: 'auto-snapshot-byte-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'byte threshold' }] }
  };
  assert.equal((await request(base, '/v1/tasks', TOKEN, { task })).status, 202);
  const claim = await (await request(base, '/v1/peers/poll', worker.session_token, {
    peer_id: 'auto-snapshot-byte-worker'
  })).json();
  assert.equal(claim.task.task_id, task.task_id);
  const health = await (await fetch(new URL('/health', base))).json();
  assert.equal(health.snapshot_sequence, 1);
  assert.equal(health.automatic_snapshots_total, 1);
  assert.equal(health.snapshot_policy_max_journal_bytes, 1);
});

test('failed automatic snapshot blocks further append and safely retries', async t => {
  const state = await setup(t, {
    snapshotPolicy: { everyEvents: 1, maxJournalBytes: 0 }
  });
  const registration = await request(state.base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: 'auto-snapshot-failure-worker',
    client_nonce: 'F'.repeat(32), capabilities: ['inference.chat']
  });
  const worker = await registration.json();
  const task = {
    task_id: 'auto-snapshot-failure-task', idempotency_key: 'auto-snapshot-failure-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'retry snapshot failure' }] }
  };
  assert.equal((await request(state.base, '/v1/tasks', TOKEN, { task })).status, 202);
  const claim = await (await request(state.base, '/v1/peers/poll', worker.session_token, {
    peer_id: 'auto-snapshot-failure-worker'
  })).json();
  assert.equal(claim.task.task_id, task.task_id);

  const originalRenameSync = fs.renameSync;
  let injected = false;
  try {
    fs.renameSync = function (source, destination) {
      if (!injected && destination === state.journalPath + '.snapshot.json') {
        injected = true;
        const error = new Error('injected automatic snapshot failure');
        error.code = 'EIO';
        throw error;
      }
      return originalRenameSync.apply(this, arguments);
    };
    const failed = await request(state.base, '/v1/peers/result', worker.session_token, {
      peer_id: 'auto-snapshot-failure-worker', task_id: task.task_id,
      fence_token: claim.fence_token, ok: true, result: { completed: true }
    });
    assert.equal(failed.status, 503);
  } finally {
    fs.renameSync = originalRenameSync;
  }
  const afterFailure = await (await fetch(new URL('/health', state.base))).json();
  assert.equal(afterFailure.automatic_snapshots_total, 1);
  assert.equal(afterFailure.automatic_snapshot_failures_total, 1);
  assert.equal(afterFailure.journal_events, 1);
  assert.equal((await (await request(state.base, '/v1/tasks/' + task.task_id, TOKEN, null, 'GET')).json()).task.status, 'LEASED');

  const retry = await request(state.base, '/v1/peers/result', worker.session_token, {
    peer_id: 'auto-snapshot-failure-worker', task_id: task.task_id,
    fence_token: claim.fence_token, ok: true, result: { completed: true }
  });
  assert.equal(retry.status, 200);
  const afterRetry = await (await fetch(new URL('/health', state.base))).json();
  assert.equal(afterRetry.automatic_snapshots_total, 2);
  assert.equal(afterRetry.automatic_snapshot_failures_total, 1);
  assert.equal(afterRetry.journal_events, 1);
});

test('terminal retention prunes oldest completed tasks durably and releases their idempotency keys', async t => {
  const state = await setup(t, {
    retention: { terminalTtlMs: 24 * 60 * 60 * 1000, maxTerminalTasks: 2 }
  });
  const peerId = 'retention-capacity-worker';
  const registration = await request(state.base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: peerId, client_nonce: 'R'.repeat(32),
    capabilities: ['inference.chat']
  });
  assert.equal(registration.status, 200);
  const session = (await registration.json()).session_token;

  for (let i = 1; i <= 3; i += 1) {
    const task = {
      task_id: 'retention-capacity-task-' + i,
      idempotency_key: 'retention-capacity-idem-' + i,
      type: 'inference.chat',
      payload: { model: 'model-x', messages: [{ role: 'user', content: 'retention ' + i }] }
    };
    assert.equal((await request(state.base, '/v1/tasks', TOKEN, { task })).status, 202);
    const claim = await (await request(state.base, '/v1/peers/poll', session, { peer_id: peerId })).json();
    assert.equal(claim.task.task_id, task.task_id);
    const result = await request(state.base, '/v1/peers/result', session, {
      peer_id: peerId, task_id: task.task_id, fence_token: claim.fence_token,
      ok: true, result: { completed: i }
    });
    assert.equal(result.status, 200);
  }

  assert.equal((await request(state.base, '/v1/tasks/retention-capacity-task-1', TOKEN, null, 'GET')).status, 404);
  assert.equal((await request(state.base, '/v1/tasks/retention-capacity-task-2', TOKEN, null, 'GET')).status, 200);
  assert.equal((await request(state.base, '/v1/tasks/retention-capacity-task-3', TOKEN, null, 'GET')).status, 200);

  const reused = await request(state.base, '/v1/tasks', TOKEN, {
    task: {
      task_id: 'retention-capacity-reused-task',
      idempotency_key: 'retention-capacity-idem-1',
      type: 'inference.chat',
      payload: { model: 'model-x', messages: [{ role: 'user', content: 'reused after retention' }] }
    }
  });
  assert.equal(reused.status, 202);
  const snapshot = await request(state.base, '/v1/admin/snapshot', TOKEN, {});
  assert.equal(snapshot.status, 200);
  const healthBefore = await (await fetch(new URL('/health', state.base))).json();
  assert.equal(healthBefore.terminal_tasks, 2);
  assert.equal(healthBefore.pruned_tasks_total, 1);

  await state.hub.close();
  const restarted = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath,
    retention: { terminalTtlMs: 24 * 60 * 60 * 1000, maxTerminalTasks: 2 }
  });
  t.after(async () => restarted.close());
  const address = await restarted.listen();
  const base = 'http://127.0.0.1:' + address.port + '/';
  assert.equal((await request(base, '/v1/tasks/retention-capacity-task-1', TOKEN, null, 'GET')).status, 404);
  const duplicate = await request(base, '/v1/tasks', TOKEN, {
    task: {
      task_id: 'retention-capacity-another-id',
      idempotency_key: 'retention-capacity-idem-1',
      type: 'inference.chat',
      payload: { model: 'model-x', messages: [{ role: 'user', content: 'duplicate after restart' }] }
    }
  });
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).duplicate, true);
  const healthAfter = await (await fetch(new URL('/health', base))).json();
  assert.equal(healthAfter.terminal_tasks, 2);
  assert.equal(healthAfter.pruned_tasks_total, 1);
});

test('terminal retention never prunes queued or leased tasks', async t => {
  const { base } = await setup(t, {
    retention: { terminalTtlMs: 24 * 60 * 60 * 1000, maxTerminalTasks: 1 }
  });
  async function register(peerId, nonce) {
    const response = await request(base, '/v1/peers/register', TOKEN, {
      protocol_version: 2, peer_id: peerId, client_nonce: nonce.repeat(32),
      capabilities: ['inference.chat']
    });
    assert.equal(response.status, 200);
    return (await response.json()).session_token;
  }
  const workerA = await register('retention-worker-a', 'A');
  const workerB = await register('retention-worker-b', 'B');
  const workerC = await register('retention-worker-c', 'C');

  async function enqueue(id) {
    const task = {
      task_id: id, idempotency_key: id + '-idem', type: 'inference.chat',
      payload: { model: 'model-x', messages: [{ role: 'user', content: id }] }
    };
    assert.equal((await request(base, '/v1/tasks', TOKEN, { task })).status, 202);
    return task;
  }
  const leasedA = await enqueue('retention-leased-a');
  const leasedB = await enqueue('retention-leased-b');
  const leasedC = await enqueue('retention-leased-c');
  const queued = await enqueue('retention-still-queued');

  const claimA = await (await request(base, '/v1/peers/poll', workerA, { peer_id: 'retention-worker-a' })).json();
  const claimB = await (await request(base, '/v1/peers/poll', workerB, { peer_id: 'retention-worker-b' })).json();
  const claimC = await (await request(base, '/v1/peers/poll', workerC, { peer_id: 'retention-worker-c' })).json();
  assert.equal(claimA.task.task_id, leasedA.task_id);
  assert.equal(claimB.task.task_id, leasedB.task_id);
  assert.equal(claimC.task.task_id, leasedC.task_id);

  for (const [worker, peerId, claim] of [
    [workerA, 'retention-worker-a', claimA],
    [workerB, 'retention-worker-b', claimB]
  ]) {
    assert.equal((await request(base, '/v1/peers/result', worker, {
      peer_id: peerId, task_id: claim.task.task_id,
      fence_token: claim.fence_token, ok: true, result: { complete: true }
    })).status, 200);
  }

  assert.equal((await request(base, '/v1/tasks/' + leasedA.task_id, TOKEN, null, 'GET')).status, 404);
  for (const task of [leasedB, leasedC, queued]) {
    const response = await request(base, '/v1/tasks/' + task.task_id, TOKEN, null, 'GET');
    assert.equal(response.status, 200);
  }
  const leasedState = await (await request(base, '/v1/tasks/' + leasedC.task_id, TOKEN, null, 'GET')).json();
  const queuedState = await (await request(base, '/v1/tasks/' + queued.task_id, TOKEN, null, 'GET')).json();
  assert.equal(leasedState.task.status, 'LEASED');
  assert.equal(queuedState.task.status, 'QUEUED');
});

test('terminal TTL sweep durably expires records and allows idempotency reuse', async t => {
  let clock = 1800000010000;
  const { base } = await setup(t, {
    now: () => clock,
    retention: { terminalTtlMs: 1000, maxTerminalTasks: 10 }
  });
  const peerId = 'retention-ttl-worker';
  const registration = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: peerId, client_nonce: 'T'.repeat(32),
    capabilities: ['inference.chat']
  });
  assert.equal(registration.status, 200);
  const session = (await registration.json()).session_token;
  const task = {
    task_id: 'retention-ttl-task',
    idempotency_key: 'retention-ttl-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'expire this record' }] }
  };
  assert.equal((await request(base, '/v1/tasks', TOKEN, { task })).status, 202);
  const claim = await (await request(base, '/v1/peers/poll', session, { peer_id: peerId })).json();
  assert.equal(claim.task.task_id, task.task_id);
  assert.equal((await request(base, '/v1/peers/result', session, {
    peer_id: peerId, task_id: task.task_id, fence_token: claim.fence_token,
    ok: true, result: { completed: true }
  })).status, 200);

  clock += 1001;
  const sweep = await request(base, '/v1/admin/retention/sweep', TOKEN, {});
  assert.equal(sweep.status, 200);
  const sweepBody = await sweep.json();
  assert.equal(sweepBody.pruned, 1);
  assert.equal(sweepBody.terminal_tasks, 0);
  assert.equal((await request(base, '/v1/tasks/retention-ttl-task', TOKEN, null, 'GET')).status, 404);

  const reused = await request(base, '/v1/tasks', TOKEN, {
    task: { ...task, task_id: 'retention-ttl-reused-task' }
  });
  assert.equal(reused.status, 202);
  const health = await (await fetch(new URL('/health', base))).json();
  assert.equal(health.pruned_tasks_total, 1);
});

test('remote URLs require HTTPS while loopback development may use HTTP', () => {
  assert.equal(validateBaseUrl('http://127.0.0.1:18990/').hostname, '127.0.0.1');
  assert.equal(validateBaseUrl('https://peer.example/').hostname, 'peer.example');
  assert.throws(() => validateBaseUrl('http://peer.example/'), { code: 'https_required' });
  assert.throws(() => validateBaseUrl('https://user:pass@peer.example/'), { code: 'https_required' });
});


test('malformed unauthenticated request target returns 400 without stopping the hub', async t => {
  const { base } = await setup(t);
  const port = Number(new URL(base).port);
  const response = await new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    let raw = '';
    socket.setEncoding('utf8');
    socket.on('connect', () => {
      socket.write('GET // HTTP/1.1\\r\\nHost: 127.0.0.1\\r\\nConnection: close\\r\\n\\r\\n');
    });
    socket.on('data', chunk => { raw += chunk; });
    socket.on('end', () => resolve(raw));
    socket.on('error', reject);
  });
  assert.ok(response.startsWith('HTTP/1.1 400 '));

  const health = await fetch(new URL('/health', base));
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);
});

test('hub refuses weak secrets and non-loopback plaintext binds', () => {
  assert.throws(() => createPeerLinkHub({ token: 'short' }), /at least 32 characters/);
  assert.throws(() => createPeerLinkHub({ token: TOKEN, host: '0.0.0.0' }), /require TLS/);
});

test('authenticated registration echoes nonce and returns a scoped peer session', async t => {
  const { base } = await setup(t);
  const nonce = 'A'.repeat(32);
  const bad = await request(base, '/v1/peers/register', 'wrong-token', {
    protocol_version: 2, peer_id: PEER, client_nonce: nonce, capabilities: ['inference.chat']
  });
  assert.equal(bad.status, 401);
  const good = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: PEER, client_nonce: nonce, capabilities: ['inference.chat']
  });
  const data = await good.json();
  assert.equal(good.status, 200);
  assert.equal(data.client_nonce, nonce);
  assert.equal(data.protocol_version, 2);
  assert.ok(data.session_token.length >= 32);
});

test('agent claims bounded inference task, calls local runtime, and returns result', async t => {
  const { base } = await setup(t);
  const calls = [];
  const fakeFetch = async (url, init) => {
    const parsed = new URL(url);
    calls.push({ url: parsed.href, init });
    if (parsed.pathname === '/v1/chat/completions') {
      return Response.json({ model: 'hf-test-model', choices: [{ message: { content: 'PeerLink inference verified' } }], usage: { total_tokens: 9 } });
    }
    return fetch(url, init);
  };
  const agent = createPeerLinkAgent({
    hubUrl: base, token: TOKEN, peerId: PEER,
    inferenceUrl: 'http://127.0.0.1:11800', fetchImpl: fakeFetch
  });
  await agent.connect();
  // Submit through the controller credential, not the peer session.
  const queued = await request(base, '/v1/tasks', TOKEN, {
    task: {
      task_id: 'peerlink-task-1', idempotency_key: 'peerlink-idem-0001',
      type: 'inference.chat',
      payload: { model: 'hf-test-model', messages: [{ role: 'user', content: 'Return a short test string.' }], max_tokens: 32 }
    }
  });
  assert.equal(queued.status, 202);
  const result = await agent.runOnce();
  assert.equal(result.status, 'COMPLETED');
  const status = await fetch(new URL('/v1/tasks/peerlink-task-1', base), { headers: { authorization: 'Bearer ' + TOKEN } });
  const view = await status.json();
  assert.equal(view.task.status, 'COMPLETED');
  assert.equal(view.task.result.response, 'PeerLink inference verified');
  assert.ok(calls.some(call => new URL(call.url).pathname === '/v1/chat/completions'));
});

test('idempotency prevents duplicate queue records and task types are allowlisted', async t => {
  const { base } = await setup(t);
  const task = {
    task_id: 'peerlink-task-2', idempotency_key: 'peerlink-idem-0002',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'hello' }] }
  };
  const first = await request(base, '/v1/tasks', TOKEN, { task });
  const duplicate = await request(base, '/v1/tasks', TOKEN, { task: { ...task, task_id: 'peerlink-task-2b' } });
  assert.equal(first.status, 202);
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).duplicate, true);
  const rejected = await request(base, '/v1/tasks', TOKEN, { task: { ...task, idempotency_key: 'peerlink-idem-0003', type: 'shell.exec' } });
  assert.equal(rejected.status, 400);
});

test('FIFO dispatch preserves order through compaction and lease requeue', async t => {
  let clock = 1800000003000;
  const { base } = await setup(t, { now: () => clock, leaseMs: 10000 });
  async function register(peerId, nonce) {
    const response = await request(base, '/v1/peers/register', TOKEN, {
      protocol_version: 2, peer_id: peerId, client_nonce: nonce.repeat(32),
      capabilities: ['inference.chat']
    });
    assert.equal(response.status, 200);
    return (await response.json()).session_token;
  }
  const sessionA = await register('fifo-worker-a', 'A');
  const sessionB = await register('fifo-worker-b', 'B');
  const total = 130;
  for (let i = 0; i < total; i += 1) {
    const id = 'fifo-task-' + String(i).padStart(3, '0');
    const queued = await request(base, '/v1/tasks', TOKEN, {
      task: {
        task_id: id, idempotency_key: 'fifo-idempotency-' + String(i).padStart(3, '0'),
        type: 'inference.chat',
        payload: { model: 'model-x', messages: [{ role: 'user', content: 'FIFO item ' + i }] }
      }
    });
    assert.equal(queued.status, 202);
  }

  const first = await (await request(base, '/v1/peers/poll', sessionA, { peer_id: 'fifo-worker-a' })).json();
  assert.equal(first.task.task_id, 'fifo-task-000');
  assert.equal(first.fence_token, 1);

  // Expiry requeues the first task at the tail; it must not jump ahead of older queued work.
  clock += 10001;
  for (let i = 1; i < total; i += 1) {
    const next = await (await request(base, '/v1/peers/poll', sessionB, { peer_id: 'fifo-worker-b' })).json();
    assert.equal(next.task.task_id, 'fifo-task-' + String(i).padStart(3, '0'));
  }
  const requeued = await (await request(base, '/v1/peers/poll', sessionB, { peer_id: 'fifo-worker-b' })).json();
  assert.equal(requeued.task.task_id, 'fifo-task-000');
  assert.equal(requeued.fence_token, 2);
});

test('failed durable claim append does not advance the FIFO queue head', async t => {
  const { base } = await setup(t);
  const registration = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: 'durable-queue-worker', client_nonce: 'D'.repeat(32),
    capabilities: ['inference.chat']
  });
  const session = (await registration.json()).session_token;
  const queued = await request(base, '/v1/tasks', TOKEN, {
    task: {
      task_id: 'durable-queue-task', idempotency_key: 'durable-queue-idem-01',
      type: 'inference.chat',
      payload: { model: 'model-x', messages: [{ role: 'user', content: 'retry durable claim' }] }
    }
  });
  assert.equal(queued.status, 202);

  const originalWriteSync = fs.writeSync;
  let injected = false;
  fs.writeSync = function (...args) {
    const data = Buffer.isBuffer(args[1]) ? args[1].toString('utf8') : String(args[1]);
    if (!injected && data.includes('"kind":"task_claimed"')) {
      injected = true;
      throw new Error('injected_journal_write_failure');
    }
    return originalWriteSync.apply(this, args);
  };
  try {
    const failed = await request(base, '/v1/peers/poll', session, { peer_id: 'durable-queue-worker' });
    assert.equal(failed.status, 400);
  } finally {
    fs.writeSync = originalWriteSync;
  }
  assert.equal(injected, true);

  const retry = await (await request(base, '/v1/peers/poll', session, { peer_id: 'durable-queue-worker' })).json();
  assert.equal(retry.task.task_id, 'durable-queue-task');
  assert.equal(retry.fence_token, 1);
});

test('append-only journal restores queued work after hub restart', async t => {
  const state = await setup(t);
  const queued = await request(state.base, '/v1/tasks', TOKEN, {
    task: {
      task_id: 'peerlink-durable-1', idempotency_key: 'peerlink-durable-0001',
      type: 'inference.chat', payload: { model: 'model-x', messages: [{ role: 'user', content: 'persist me' }] }
    }
  });
  assert.equal(queued.status, 202);
  await state.hub.close();
  const restarted = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath
  });
  const address = await restarted.listen();
  const response = await fetch('http://127.0.0.1:' + address.port + '/v1/tasks/peerlink-durable-1', {
    headers: { authorization: 'Bearer ' + TOKEN }
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).task.status, 'QUEUED');
  await restarted.close();
});


test('orchestrator PeerLink client submits a bounded role task and waits for its worker result', async () => {
  const { invokePeerLinkRuntime } = require('./peerlink-client.cjs');
  const calls = [];
  let polls = 0;
  const result = await invokePeerLinkRuntime({
    agent: { id: 'security-reviewer', objective: 'Find concrete security failures.' },
    goal: 'Review the current transport boundary.',
    model: 'heavenzfire-qwen',
    peerLinkUrl: 'http://127.0.0.1:18990',
    peerLinkToken: TOKEN,
    timeoutMs: 5000,
    pollIntervalMs: 1,
    fetchImpl: async (url, init) => {
      const parsed = new URL(url);
      calls.push({ path: parsed.pathname, authorization: init.headers.authorization, body: init.body && JSON.parse(init.body) });
      if (parsed.pathname === '/v1/tasks') {
        return Response.json({ ok: true, task: { task_id: 'uf-test' } }, { status: 202 });
      }
      polls++;
      if (polls === 1) return Response.json({ ok: true, task: { status: 'QUEUED' } });
      return Response.json({ ok: true, task: {
        status: 'COMPLETED', peer_id: PEER,
        result: { model: 'heavenzfire-qwen', response: 'Found one bounded risk.', usage: { total_tokens: 20 } }
      } });
    }
  });
  assert.equal(result.state, 'completed');
  assert.equal(result.provider, 'peerlink');
  assert.equal(result.output, 'Found one bounded risk.');
  assert.equal(result.peerId, PEER);
  assert.equal(calls[0].path, '/v1/tasks');
  assert.equal(calls[0].authorization, 'Bearer ' + TOKEN);
  assert.equal(calls[0].body.task.type, 'inference.chat');
  assert.equal(calls[0].body.task.payload.messages[0].role, 'system');
  assert.equal(calls[0].body.task.payload.max_tokens, 256);
  assert.ok(calls.some(call => /^\/v1\/tasks\/uf-[0-9a-f-]{36}$/.test(call.path)));
});

test('PeerLink client rejects remote plaintext and malformed credentials', async () => {
  const { validatePeerLinkUrl, invokePeerLinkRuntime } = require('./peerlink-client.cjs');
  assert.throws(() => validatePeerLinkUrl('http://192.168.1.20:18990'), /https_or_loopback/);
  assert.throws(() => validatePeerLinkUrl('https://user:pass@example.net/'), /https_or_loopback/);
  await assert.rejects(() => invokePeerLinkRuntime({
    agent: { id: 'reviewer', objective: 'review' }, goal: 'test', model: 'm',
    peerLinkUrl: 'http://127.0.0.1:18990', peerLinkToken: 'short'
  }), /peerlink_bearer_token_required/);
});


test('real PeerLink hub, orchestrator client, and worker complete an end-to-end inference task', async t => {
  const { invokePeerLinkRuntime } = require('./peerlink-client.cjs');
  const { base } = await setup(t);
  const agentFetch = async (url, init) => {
    const parsed = new URL(url);
    if (parsed.port === '11800' && parsed.pathname === '/v1/chat/completions') {
      return Response.json({
        model: 'arm64-qwen-test',
        choices: [{ message: { content: 'End-to-end PeerLink inference passed.' } }],
        usage: { total_tokens: 17 }
      });
    }
    return fetch(url, init);
  };
  const agent = createPeerLinkAgent({
    hubUrl: base, token: TOKEN, peerId: PEER,
    inferenceUrl: 'http://127.0.0.1:11800', model: 'arm64-qwen-test',
    fetchImpl: agentFetch
  });
  await agent.connect();

  const resultPromise = invokePeerLinkRuntime({
    agent: { id: 'integration-reviewer', objective: 'Verify the actual transport round trip.' },
    goal: 'Return the integration test result.',
    model: 'arm64-qwen-test',
    peerLinkUrl: base,
    peerLinkToken: TOKEN,
    timeoutMs: 5000,
    pollIntervalMs: 5
  });
  const workerPromise = (async () => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const outcome = await agent.runOnce();
      if (outcome.status === 'COMPLETED') return outcome;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw new Error('worker_task_not_received');
  })();

  const [result, worker] = await Promise.all([resultPromise, workerPromise]);
  assert.equal(worker.status, 'COMPLETED');
  assert.equal(result.state, 'completed');
  assert.equal(result.provider, 'peerlink');
  assert.equal(result.peerId, PEER);
  assert.equal(result.output, 'End-to-end PeerLink inference passed.');
});


test('duplicate peer registration cannot replace an existing authenticated session', async t => {
  const { base } = await setup(t);
  const registration = {
    protocol_version: 2, peer_id: 'unique-peer-node',
    client_nonce: 'B'.repeat(32), capabilities: ['inference.chat']
  };
  const first = await request(base, '/v1/peers/register', TOKEN, registration);
  assert.equal(first.status, 200);
  const firstSession = await first.json();

  const duplicate = await request(base, '/v1/peers/register', TOKEN, {
    ...registration, client_nonce: 'C'.repeat(32)
  });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).error, 'peer_id_already_registered');

  const heartbeat = await request(base, '/v1/peers/heartbeat', firstSession.session_token, {
    peer_id: 'unique-peer-node'
  });
  assert.equal(heartbeat.status, 200);
});

test('peer session lookup remains identity-scoped with many registered peers', async t => {
  const { base } = await setup(t);
  const sessions = [];
  const peerIds = [];
  for (let i = 0; i < 32; i += 1) {
    const peerId = 'session-index-peer-' + String(i).padStart(2, '0');
    const nonce = 'N' + String(i).padStart(31, '0');
    const registration = await request(base, '/v1/peers/register', TOKEN, {
      protocol_version: 2, peer_id: peerId, client_nonce: nonce,
      capabilities: ['inference.chat']
    });
    assert.equal(registration.status, 200);
    sessions.push((await registration.json()).session_token);
    peerIds.push(peerId);
  }

  const last = peerIds.length - 1;
  const crossed = await request(base, '/v1/peers/poll', sessions[0], { peer_id: peerIds[last] });
  assert.equal(crossed.status, 403);

  const valid = await request(base, '/v1/peers/poll', sessions[last], { peer_id: peerIds[last] });
  assert.equal(valid.status, 200);
  assert.equal((await valid.json()).idle, true);

  const unknown = await request(base, '/v1/peers/poll', 'not-a-peer-session-token', { peer_id: peerIds[last] });
  assert.equal(unknown.status, 401);
});

test('hub constructor rejects incomplete TLS key or certificate configuration', () => {
  assert.throws(() => createPeerLinkHub({
    token: TOKEN, host: '0.0.0.0', tls: { key: 'non-empty-key' }
  }), /TLS requires non-empty key and certificate/);
  assert.throws(() => createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', tls: { cert: 'non-empty-cert' }
  }), /TLS requires non-empty key and certificate/);
  assert.throws(() => createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', tls: { key: '', cert: 'non-empty-cert' }
  }), /TLS requires non-empty key and certificate/);
});

test('result endpoint rejects oversized serialized inference results without completing the lease', async t => {
  const { base } = await setup(t);
  const registration = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: 'result-bound-peer',
    client_nonce: 'D'.repeat(32), capabilities: ['inference.chat']
  });
  assert.equal(registration.status, 200);
  const session = await registration.json();

  const queued = await request(base, '/v1/tasks', TOKEN, {
    task: {
      task_id: 'result-bound-task', idempotency_key: 'result-bound-idem-01',
      type: 'inference.chat',
      payload: { model: 'model-x', messages: [{ role: 'user', content: 'bounded result test' }] }
    }
  });
  assert.equal(queued.status, 202);

  const claimed = await request(base, '/v1/peers/poll', session.session_token, {
    peer_id: 'result-bound-peer'
  });
  assert.equal(claimed.status, 200);
  const claimData = await claimed.json();
  assert.equal(claimData.task.task_id, 'result-bound-task');

  const oversized = await request(base, '/v1/peers/result', session.session_token, {
    peer_id: 'result-bound-peer', task_id: 'result-bound-task', fence_token: claimData.fence_token,
    ok: true, result: { response: 'x'.repeat(49 * 1024) }
  });
  assert.equal(oversized.status, 413);
  assert.equal((await oversized.json()).error, 'result_payload_too_large');

  const status = await fetch(new URL('/v1/tasks/result-bound-task', base), {
    headers: { authorization: 'Bearer ' + TOKEN }
  });
  assert.equal((await status.json()).task.status, 'LEASED');
});

test('request JSON decoder preserves multibyte UTF-8 split across TCP chunks', async () => {
  const { EventEmitter } = require('node:events');
  const { readJson } = require('./peerlink-protocol.cjs');
  const requestStream = new EventEmitter();
  const bytes = Buffer.from(JSON.stringify({ content: 'before-€-after-🧪' }), 'utf8');
  const splitAt = bytes.indexOf(Buffer.from('€')) + 1;
  const parsedPromise = readJson(requestStream);
  requestStream.emit('data', bytes.subarray(0, splitAt));
  requestStream.emit('data', bytes.subarray(splitAt));
  requestStream.emit('end');
  assert.deepEqual(await parsedPromise, { content: 'before-€-after-🧪' });
});


test('distributed leases issue monotonic fencing tokens and reject stale worker results', async t => {
  let clock = 1800000000000;
  const state = await setup(t, { now: () => clock, leaseMs: 10000 });
  const registration = await request(state.base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: PEER, client_nonce: 'N'.repeat(32),
    capabilities: ['inference.chat'],
    resources: { cpu_count: 8, total_memory_bytes: 8589934592, available_memory_bytes: 4294967296, backend_slots: 1, active_workers: 0 }
  });
  assert.equal(registration.status, 200);
  const session = (await registration.json()).session_token;
  const queued = await request(state.base, '/v1/tasks', TOKEN, {
    task: { task_id: 'fenced-task-1', idempotency_key: 'fenced-idem-0001', type: 'inference.chat',
      payload: { model: 'model-x', messages: [{ role: 'user', content: 'fence this task' }] } }
  });
  assert.equal(queued.status, 202);
  const first = await (await request(state.base, '/v1/peers/poll', session, { peer_id: PEER })).json();
  assert.equal(first.fence_token, 1);
  clock += 10001;
  const second = await (await request(state.base, '/v1/peers/poll', session, { peer_id: PEER })).json();
  assert.equal(second.fence_token, 2);
  const stale = await request(state.base, '/v1/peers/result', session, {
    peer_id: PEER, task_id: 'fenced-task-1', fence_token: first.fence_token, ok: true,
    result: { response: 'stale worker must not commit' }
  });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error, 'task_fence_token_mismatch');
  const accepted = await request(state.base, '/v1/peers/result', session, {
    peer_id: PEER, task_id: 'fenced-task-1', fence_token: second.fence_token, ok: true,
    result: { response: 'current lease committed' }
  });
  assert.equal(accepted.status, 200);
  const task = await (await request(state.base, '/v1/tasks/fenced-task-1', TOKEN, null, 'GET')).json();
  assert.equal(task.task.fence_token, 2);
  assert.equal(task.task.status, 'COMPLETED');
});

test('controller node inventory exposes bounded resource claims but never session credentials', async t => {
  const { base } = await setup(t);
  const registration = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: PEER, client_nonce: 'R'.repeat(32),
    capabilities: ['inference.chat'],
    resources: { cpu_count: 4, total_memory_bytes: 4096, available_memory_bytes: 2048, backend_slots: 1, active_workers: 0 }
  });
  assert.equal(registration.status, 200);
  const inventory = await request(base, '/v1/admin/nodes', TOKEN, null, 'GET');
  assert.equal(inventory.status, 200);
  const data = await inventory.json();
  assert.equal(data.nodes.length, 1);
  assert.equal(data.nodes[0].resources.available_memory_bytes, 2048);
  assert.equal(JSON.stringify(data).includes('session_token'), false);
  const health = await (await fetch(new URL('/health', base))).json();
  assert.equal(health.peers_online, 1);
  assert.equal(Object.hasOwn(health, 'peer_registry'), false);
  assert.equal(JSON.stringify(health).includes(PEER), false);
});

test('peer registration rejects impossible resource telemetry', async t => {
  const { base } = await setup(t);
  const response = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: PEER, client_nonce: 'X'.repeat(32),
    capabilities: ['inference.chat'],
    resources: { cpu_count: 4, total_memory_bytes: 100, available_memory_bytes: 101 }
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'invalid_resources');
});


test('restart preserves the fencing generation before the next worker claim', async t => {
  let clock = 1800000001000;
  const state = await setup(t, { now: () => clock, leaseMs: 10000 });
  const registration = await request(state.base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: PEER, client_nonce: 'S'.repeat(32), capabilities: ['inference.chat']
  });
  const session = (await registration.json()).session_token;
  await request(state.base, '/v1/tasks', TOKEN, {
    task: { task_id: 'restart-fence-task', idempotency_key: 'restart-fence-0001', type: 'inference.chat',
      payload: { model: 'model-x', messages: [{ role: 'user', content: 'recover fence generation' }] } }
  });
  const first = await (await request(state.base, '/v1/peers/poll', session, { peer_id: PEER })).json();
  assert.equal(first.fence_token, 1);
  await state.hub.close();

  const restarted = createPeerLinkHub({ token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath, now: () => clock, leaseMs: 10000 });
  const address = await restarted.listen();
  const base = 'http://127.0.0.1:' + address.port + '/';
  t.after(async () => { await restarted.close(); });
  const registeredAgain = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: PEER, client_nonce: 'T'.repeat(32), capabilities: ['inference.chat']
  });
  const newSession = (await registeredAgain.json()).session_token;
  const second = await (await request(base, '/v1/peers/poll', newSession, { peer_id: PEER })).json();
  assert.equal(second.fence_token, 2);
});


test('heartbeat cannot revive an expired lease or extend it after expiry', async t => {
  let clock = 1800000002000;
  const state = await setup(t, { now: () => clock, leaseMs: 10000 });
  const registration = await request(state.base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: PEER, client_nonce: 'H'.repeat(32), capabilities: ['inference.chat']
  });
  const session = (await registration.json()).session_token;
  await request(state.base, '/v1/tasks', TOKEN, {
    task: { task_id: 'heartbeat-expiry-task', idempotency_key: 'heartbeat-expiry-0001', type: 'inference.chat',
      payload: { model: 'model-x', messages: [{ role: 'user', content: 'heartbeat expiry boundary' }] } }
  });
  const first = await (await request(state.base, '/v1/peers/poll', session, { peer_id: PEER })).json();
  assert.equal(first.fence_token, 1);
  clock += 10001;
  const heartbeat = await request(state.base, '/v1/peers/heartbeat', session, { peer_id: PEER });
  assert.equal(heartbeat.status, 200);
  assert.equal((await heartbeat.json()).lease_extended, false);
  const task = await (await request(state.base, '/v1/tasks/heartbeat-expiry-task', TOKEN, null, 'GET')).json();
  assert.equal(task.task.status, 'QUEUED');
  const next = await (await request(state.base, '/v1/peers/poll', session, { peer_id: PEER })).json();
  assert.equal(next.fence_token, 2);
});


test('heartbeat extension invalidates stale expiry snapshots and preserves the next fence', async t => {
  let clock = 1800000004000;
  const { base } = await setup(t, { now: () => clock, leaseMs: 10000 });
  async function register(peerId, nonce) {
    const response = await request(base, '/v1/peers/register', TOKEN, {
      protocol_version: 2, peer_id: peerId, client_nonce: nonce.repeat(32),
      capabilities: ['inference.chat']
    });
    assert.equal(response.status, 200);
    return (await response.json()).session_token;
  }
  const sessionA = await register('lease-extend-a', 'A');
  const sessionB = await register('lease-extend-b', 'B');
  const queued = await request(base, '/v1/tasks', TOKEN, {
    task: { task_id: 'lease-extend-task', idempotency_key: 'lease-extend-idem-01',
      type: 'inference.chat', payload: { model: 'model-x', messages: [{ role: 'user', content: 'extend lease' }] } }
  });
  assert.equal(queued.status, 202);
  const claimed = await (await request(base, '/v1/peers/poll', sessionA, { peer_id: 'lease-extend-a' })).json();
  assert.equal(claimed.fence_token, 1);

  clock += 5000;
  const heartbeat = await request(base, '/v1/peers/heartbeat', sessionA, { peer_id: 'lease-extend-a' });
  assert.equal(heartbeat.status, 200);
  assert.equal((await heartbeat.json()).lease_extended, true);

  clock += 5001; // Pass the original deadline, but not the extended deadline.
  const sweep = await request(base, '/v1/peers/heartbeat', sessionB, { peer_id: 'lease-extend-b' });
  assert.equal(sweep.status, 200);
  assert.equal((await sweep.json()).lease_extended, false);
  const stillLeased = await (await request(base, '/v1/tasks/lease-extend-task', TOKEN, null, 'GET')).json();
  assert.equal(stillLeased.task.status, 'LEASED');

  clock += 5000;
  const expired = await request(base, '/v1/peers/poll', sessionB, { peer_id: 'lease-extend-b' });
  assert.equal(expired.status, 200);
  const reclaimed = await expired.json();
  assert.equal(reclaimed.task.task_id, 'lease-extend-task');
  assert.equal(reclaimed.fence_token, 2);
});

test('failed durable lease requeue append leaves the due lease retryable', async t => {
  let clock = 1800000005000;
  const { base } = await setup(t, { now: () => clock, leaseMs: 10000 });
  const registration = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: 'lease-append-worker', client_nonce: 'L'.repeat(32),
    capabilities: ['inference.chat']
  });
  const session = (await registration.json()).session_token;
  await request(base, '/v1/tasks', TOKEN, {
    task: { task_id: 'lease-append-task', idempotency_key: 'lease-append-idem-01',
      type: 'inference.chat', payload: { model: 'model-x', messages: [{ role: 'user', content: 'retry lease append' }] } }
  });
  const first = await (await request(base, '/v1/peers/poll', session, { peer_id: 'lease-append-worker' })).json();
  assert.equal(first.fence_token, 1);
  clock += 10001;

  const originalWriteSync = fs.writeSync;
  let injected = false;
  fs.writeSync = function (...args) {
    const data = Buffer.isBuffer(args[1]) ? args[1].toString('utf8') : String(args[1]);
    if (!injected && data.includes('"kind":"task_requeued"')) {
      injected = true;
      throw new Error('injected_lease_requeue_write_failure');
    }
    return originalWriteSync.apply(this, args);
  };
  try {
    const failed = await request(base, '/v1/peers/poll', session, { peer_id: 'lease-append-worker' });
    assert.equal(failed.status, 400);
  } finally {
    fs.writeSync = originalWriteSync;
  }
  assert.equal(injected, true);
  const unchanged = await (await request(base, '/v1/tasks/lease-append-task', TOKEN, null, 'GET')).json();
  assert.equal(unchanged.task.status, 'LEASED');
  assert.equal(unchanged.task.peer_id, 'lease-append-worker');

  const retry = await (await request(base, '/v1/peers/poll', session, { peer_id: 'lease-append-worker' })).json();
  assert.equal(retry.task.task_id, 'lease-append-task');
  assert.equal(retry.fence_token, 2);
});

test('peer heartbeat extends only that peer active leases', async t => {
  let clock = 1800000006000;
  const { base } = await setup(t, { now: () => clock, leaseMs: 10000 });
  async function register(peerId, nonce) {
    const response = await request(base, '/v1/peers/register', TOKEN, {
      protocol_version: 2, peer_id: peerId, client_nonce: nonce.repeat(32),
      capabilities: ['inference.chat']
    });
    assert.equal(response.status, 200);
    return (await response.json()).session_token;
  }
  const sessionA = await register('lease-scope-a', 'C');
  const sessionB = await register('lease-scope-b', 'D');
  for (const [taskId, key] of [['lease-scope-task-a', 'scope-idem-a'], ['lease-scope-task-b', 'scope-idem-b']]) {
    const queued = await request(base, '/v1/tasks', TOKEN, {
      task: { task_id: taskId, idempotency_key: key, type: 'inference.chat',
        payload: { model: 'model-x', messages: [{ role: 'user', content: taskId }] } }
    });
    assert.equal(queued.status, 202);
  }
  const claimA = await (await request(base, '/v1/peers/poll', sessionA, { peer_id: 'lease-scope-a' })).json();
  const claimB = await (await request(base, '/v1/peers/poll', sessionB, { peer_id: 'lease-scope-b' })).json();
  assert.equal(claimA.task.task_id, 'lease-scope-task-a');
  assert.equal(claimB.task.task_id, 'lease-scope-task-b');

  clock += 5000;
  const heartbeat = await request(base, '/v1/peers/heartbeat', sessionA, { peer_id: 'lease-scope-a' });
  assert.equal((await heartbeat.json()).lease_extended, true);
  clock += 5001;
  const peerBHeartbeat = await request(base, '/v1/peers/heartbeat', sessionB, { peer_id: 'lease-scope-b' });
  assert.equal(peerBHeartbeat.status, 200);
  assert.equal((await peerBHeartbeat.json()).lease_extended, false);

  const statusA = await (await request(base, '/v1/tasks/lease-scope-task-a', TOKEN, null, 'GET')).json();
  const statusB = await (await request(base, '/v1/tasks/lease-scope-task-b', TOKEN, null, 'GET')).json();
  assert.equal(statusA.task.status, 'LEASED');
  assert.equal(statusB.task.status, 'QUEUED');
});


test('heap compaction preserves leases when one peer refreshes behind an earlier live deadline', async t => {
  let clock = 1800000007000;
  const { base } = await setup(t, { now: () => clock, leaseMs: 10000 });
  async function register(peerId, nonce) {
    const response = await request(base, '/v1/peers/register', TOKEN, {
      protocol_version: 2, peer_id: peerId, client_nonce: nonce.repeat(32),
      capabilities: ['inference.chat']
    });
    assert.equal(response.status, 200);
    return (await response.json()).session_token;
  }
  const sessionA = await register('heap-blocker-peer', 'E');
  const sessionB = await register('heap-refresh-peer', 'F');
  for (const [taskId, key] of [['a-heap-blocker-task', 'heap-blocker-idem'], ['z-heap-refresh-task', 'heap-refresh-idem']]) {
    const queued = await request(base, '/v1/tasks', TOKEN, {
      task: { task_id: taskId, idempotency_key: key, type: 'inference.chat',
        payload: { model: 'model-x', messages: [{ role: 'user', content: taskId }] } }
    });
    assert.equal(queued.status, 202);
  }
  const claimA = await (await request(base, '/v1/peers/poll', sessionA, { peer_id: 'heap-blocker-peer' })).json();
  const claimB = await (await request(base, '/v1/peers/poll', sessionB, { peer_id: 'heap-refresh-peer' })).json();
  assert.equal(claimA.task.task_id, 'a-heap-blocker-task');
  assert.equal(claimB.task.task_id, 'z-heap-refresh-task');

  // The first peer's valid earlier deadline stays at the heap root while
  // the second peer accumulates stale snapshots behind it, forcing compaction.
  for (let i = 0; i < 70; i += 1) {
    clock += 1;
    const heartbeat = await request(base, '/v1/peers/heartbeat', sessionB, { peer_id: 'heap-refresh-peer' });
    assert.equal(heartbeat.status, 200);
    assert.equal((await heartbeat.json()).lease_extended, true);
  }

  clock = 1800000017001; // First lease expired; refreshed second lease still has time remaining.
  const sweep = await request(base, '/v1/peers/heartbeat', sessionA, { peer_id: 'heap-blocker-peer' });
  assert.equal(sweep.status, 200);
  const blocker = await (await request(base, '/v1/tasks/a-heap-blocker-task', TOKEN, null, 'GET')).json();
  const refreshed = await (await request(base, '/v1/tasks/z-heap-refresh-task', TOKEN, null, 'GET')).json();
  assert.equal(blocker.task.status, 'QUEUED');
  assert.equal(refreshed.task.status, 'LEASED');

  clock += 70;
  const finalSweep = await request(base, '/v1/peers/heartbeat', sessionB, { peer_id: 'heap-refresh-peer' });
  assert.equal(finalSweep.status, 200);
  const expiredRefresh = await (await request(base, '/v1/tasks/z-heap-refresh-task', TOKEN, null, 'GET')).json();
  assert.equal(expiredRefresh.task.status, 'QUEUED');
});


test('checksummed snapshot compacts the journal and replays only post-snapshot events', async t => {
  const state = await setup(t);
  const registration = await request(state.base, '/v1/peers/register', TOKEN, {
    protocol_version: 2, peer_id: 'snapshot-worker',
    client_nonce: 'N'.repeat(32), capabilities: ['inference.chat']
  });
  assert.equal(registration.status, 200);
  const worker = await registration.json();

  const completedTask = {
    task_id: 'snapshot-terminal-task', idempotency_key: 'snapshot-terminal-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'persist terminal result' }] }
  };
  const queuedTask = {
    task_id: 'snapshot-queued-task', idempotency_key: 'snapshot-queued-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'preserve queued work' }] }
  };
  const leasedTask = {
    task_id: 'snapshot-leased-task', idempotency_key: 'snapshot-leased-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'recover interrupted lease' }] }
  };
  assert.equal((await request(state.base, '/v1/tasks', TOKEN, { task: completedTask })).status, 202);
  const claim = await request(state.base, '/v1/peers/poll', worker.session_token, {
    peer_id: 'snapshot-worker'
  });
  const completedClaim = await claim.json();
  assert.equal(completedClaim.task.task_id, completedTask.task_id);
  assert.equal((await request(state.base, '/v1/peers/result', worker.session_token, {
    peer_id: 'snapshot-worker', task_id: completedTask.task_id,
    fence_token: completedClaim.fence_token,
    ok: true, result: { response: 'snapshot retained this result' }
  })).status, 200);
  assert.equal((await request(state.base, '/v1/tasks', TOKEN, { task: queuedTask })).status, 202);
  assert.equal((await request(state.base, '/v1/tasks', TOKEN, { task: leasedTask })).status, 202);
  const activeLease = await request(state.base, '/v1/peers/poll', worker.session_token, {
    peer_id: 'snapshot-worker'
  });
  assert.equal((await activeLease.json()).task.task_id, queuedTask.task_id);

  const peerSnapshotAttempt = await request(state.base, '/v1/admin/snapshot', worker.session_token, {});
  assert.equal(peerSnapshotAttempt.status, 403);

  const snapshotResponse = await request(state.base, '/v1/admin/snapshot', TOKEN, {});
  assert.equal(snapshotResponse.status, 200);
  const snapshot = await snapshotResponse.json();
  assert.equal(snapshot.snapshot_sequence, 6);
  assert.equal(snapshot.snapshot_tasks, 3);
  assert.equal(snapshot.journal_events, 0);
  assert.equal(snapshot.journal_bytes, 0);
  assert.equal(fs.statSync(state.journalPath).size, 0);
  assert.ok(fs.existsSync(state.journalPath + '.snapshot.json'));

  const postSnapshotTask = {
    task_id: 'post-snapshot-task', idempotency_key: 'post-snapshot-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'replay after snapshot' }] }
  };
  assert.equal((await request(state.base, '/v1/tasks', TOKEN, { task: postSnapshotTask })).status, 202);
  const afterAppend = await (await fetch(new URL('/health', state.base))).json();
  assert.equal(afterAppend.journal_events, 1);
  assert.equal(afterAppend.snapshot_sequence, 6);

  await state.hub.close();
  const restarted = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath
  });
  const address = await restarted.listen();
  const base = 'http://127.0.0.1:' + address.port + '/';
  try {
    const terminalStatus = await fetch(new URL('/v1/tasks/' + completedTask.task_id, base), {
      headers: { authorization: 'Bearer ' + TOKEN }
    });
    const terminal = await terminalStatus.json();
    assert.equal(terminal.task.status, 'COMPLETED');
    assert.deepEqual(terminal.task.result, { response: 'snapshot retained this result' });

    const duplicate = await request(base, '/v1/tasks', TOKEN, {
      task: { ...completedTask, task_id: 'snapshot-duplicate-task' }
    });
    assert.equal(duplicate.status, 200);
    assert.equal((await duplicate.json()).duplicate, true);
    const replayHealth = await (await fetch(new URL('/health', base))).json();
    assert.equal(replayHealth.snapshot_sequence, 6);
    assert.equal(replayHealth.journal_events, 1);

    const newRegistration = await request(base, '/v1/peers/register', TOKEN, {
      protocol_version: 2, peer_id: 'snapshot-recovery-worker',
      client_nonce: 'P'.repeat(32), capabilities: ['inference.chat']
    });
    const recoveredWorker = await newRegistration.json();
    const first = await request(base, '/v1/peers/poll', recoveredWorker.session_token, {
      peer_id: 'snapshot-recovery-worker'
    });
    const firstClaim = await first.json();
    assert.equal(firstClaim.task.task_id, queuedTask.task_id);
    assert.equal(firstClaim.fence_token, 2); // The interrupted lease cannot reuse its old fence.
    const second = await request(base, '/v1/peers/poll', recoveredWorker.session_token, {
      peer_id: 'snapshot-recovery-worker'
    });
    const secondClaim = await second.json();
    assert.equal(secondClaim.task.task_id, leasedTask.task_id);
    assert.equal(secondClaim.fence_token, 1);
    const third = await request(base, '/v1/peers/poll', recoveredWorker.session_token, {
      peer_id: 'snapshot-recovery-worker'
    });
    assert.equal((await third.json()).task.task_id, postSnapshotTask.task_id);
    const health = await (await fetch(new URL('/health', base))).json();
    assert.equal(health.snapshot_sequence, 6);
    assert.equal(health.journal_events, 4);
  } finally {
    await restarted.close();
  }
});

test('snapshot checksum mismatch fails closed without replaying uncertain state', async t => {
  const state = await setup(t);
  const task = {
    task_id: 'snapshot-corruption-task', idempotency_key: 'snapshot-corruption-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'detect tampering' }] }
  };
  assert.equal((await request(state.base, '/v1/tasks', TOKEN, { task })).status, 202);
  assert.equal((await request(state.base, '/v1/admin/snapshot', TOKEN, {})).status, 200);
  await state.hub.close();

  const snapshotPath = state.journalPath + '.snapshot.json';
  const envelope = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  envelope.payload.tasks[0].status = 'FAILED';
  fs.writeFileSync(snapshotPath, JSON.stringify(envelope) + '\n', 'utf8');
  assert.throws(
    () => createPeerLinkHub({
      token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath
    }),
    /snapshot checksum mismatch/
  );
});

test('snapshot remains recoverable when journal compaction fails after snapshot commit', async t => {
  const state = await setup(t);
  const task = {
    task_id: 'snapshot-compaction-failure-task',
    idempotency_key: 'snapshot-compaction-failure-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'survive compaction failure' }] }
  };
  assert.equal((await request(state.base, '/v1/tasks', TOKEN, { task })).status, 202);

  const originalRenameSync = fs.renameSync;
  let injected = false;
  let response;
  try {
    fs.renameSync = function (source, destination) {
      if (!injected && destination === state.journalPath && String(source).includes('.tmp-')) {
        injected = true;
        const error = new Error('injected journal compaction failure');
        error.code = 'EIO';
        throw error;
      }
      return originalRenameSync.apply(this, arguments);
    };
    response = await request(state.base, '/v1/admin/snapshot', TOKEN, {});
  } finally {
    fs.renameSync = originalRenameSync;
  }

  assert.equal(injected, true);
  assert.equal(response.status, 500);
  assert.ok(fs.existsSync(state.journalPath + '.snapshot.json'));
  assert.ok(fs.statSync(state.journalPath).size > 0);

  await state.hub.close();
  const restarted = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath
  });
  const address = await restarted.listen();
  const base = 'http://127.0.0.1:' + address.port + '/';
  try {
    const recovered = await fetch(new URL('/v1/tasks/' + task.task_id, base), {
      headers: { authorization: 'Bearer ' + TOKEN }
    });
    assert.equal(recovered.status, 200);
    assert.equal((await recovered.json()).task.status, 'QUEUED');
    const health = await (await fetch(new URL('/health', base))).json();
    assert.equal(health.snapshot_sequence, 1);
    assert.equal(health.queued_tasks, 1);
  } finally {
    await restarted.close();
  }
});


test('partial journal writes are truncated before a retry reuses the sequence', async t => {
  const state = await setup(t);
  const task = {
    task_id: 'partial-append-task', idempotency_key: 'partial-append-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'rollback partial append' }] }
  };
  const originalWriteSync = fs.writeSync;
  let injected = false;
  let failed;
  try {
    fs.writeSync = function (fd, data, ...args) {
      if (!injected && typeof data === 'string') {
        injected = true;
        const partial = data.slice(0, Math.max(1, Math.floor(data.length / 2)));
        originalWriteSync.call(this, fd, partial);
        throw new Error('injected partial journal write');
      }
      return originalWriteSync.call(this, fd, data, ...args);
    };
    failed = await request(state.base, '/v1/tasks', TOKEN, { task });
  } finally {
    fs.writeSync = originalWriteSync;
  }

  assert.equal(injected, true);
  assert.equal(failed.status, 400);
  assert.equal(fs.readFileSync(state.journalPath, 'utf8'), '');

  const retry = await request(state.base, '/v1/tasks', TOKEN, { task });
  assert.equal(retry.status, 202);
  const events = fs.readFileSync(state.journalPath, 'utf8').trim().split(/\r?\n/)
    .map(line => JSON.parse(line));
  assert.equal(events.length, 1);
  assert.equal(events[0].seq, 1);

  await state.hub.close();
  const restarted = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath
  });
  const address = await restarted.listen();
  const base = 'http://127.0.0.1:' + address.port + '/';
  try {
    const recovered = await fetch(new URL('/v1/tasks/' + task.task_id, base), {
      headers: { authorization: 'Bearer ' + TOKEN }
    });
    assert.equal(recovered.status, 200);
    assert.equal((await recovered.json()).task.status, 'QUEUED');
  } finally {
    await restarted.close();
  }
});


test('repeated snapshots and coordinator restarts preserve monotonic state without journal growth', async t => {
  const state = await setup(t);
  let hub = state.hub;
  t.after(async () => { await hub.close(); });
  let base = state.base;
  const completed = [];

  async function registerWorker(cycle) {
    const response = await request(base, '/v1/peers/register', TOKEN, {
      protocol_version: 2,
      peer_id: 'snapshot-cycle-worker-' + cycle,
      client_nonce: String(cycle).padStart(32, 'N').slice(-32),
      capabilities: ['inference.chat']
    });
    assert.equal(response.status, 200);
    return response.json();
  }

  async function restart() {
    await hub.close();
    hub = createPeerLinkHub({
      token: TOKEN, host: '127.0.0.1', port: 0,
      journalPath: state.journalPath
    });
    const address = await hub.listen();
    base = 'http://127.0.0.1:' + address.port + '/';
  }

  for (let cycle = 1; cycle <= 4; cycle++) {
    const task = {
      task_id: 'snapshot-cycle-task-' + cycle,
      idempotency_key: 'snapshot-cycle-idem-' + cycle,
      type: 'inference.chat',
      payload: { model: 'model-x', messages: [{ role: 'user', content: 'snapshot cycle ' + cycle }] }
    };
    assert.equal((await request(base, '/v1/tasks', TOKEN, { task })).status, 202);

    const worker = await registerWorker(cycle);
    const claimResponse = await request(base, '/v1/peers/poll', worker.session_token, {
      peer_id: 'snapshot-cycle-worker-' + cycle
    });
    const claim = await claimResponse.json();
    assert.equal(claim.task.task_id, task.task_id);
    assert.equal(claim.fence_token, 1);

    assert.equal((await request(base, '/v1/peers/result', worker.session_token, {
      peer_id: 'snapshot-cycle-worker-' + cycle,
      task_id: task.task_id,
      fence_token: claim.fence_token,
      ok: true,
      result: { cycle, response: 'durable-cycle-' + cycle }
    })).status, 200);
    completed.push(task);

    const snapshotResponse = await request(base, '/v1/admin/snapshot', TOKEN, {});
    assert.equal(snapshotResponse.status, 200);
    const snapshot = await snapshotResponse.json();
    assert.equal(snapshot.snapshot_sequence, cycle * 3);
    assert.equal(snapshot.snapshot_tasks, cycle);
    assert.equal(snapshot.journal_events, 0);
    assert.equal(snapshot.journal_bytes, 0);
    assert.equal(fs.statSync(state.journalPath).size, 0);

    await restart();
    const health = await (await fetch(new URL('/health', base))).json();
    assert.equal(health.snapshot_sequence, cycle * 3);
    assert.equal(health.journal_events, 0);

    for (const saved of completed) {
      const response = await request(base, '/v1/tasks/' + saved.task_id, TOKEN, null, 'GET');
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.task.status, 'COMPLETED');
      assert.equal(body.task.fence_token, 1);
      assert.deepEqual(body.task.result, {
        cycle: Number(saved.task_id.split('-').at(-1)),
        response: 'durable-cycle-' + saved.task_id.split('-').at(-1)
      });
    }

    const duplicate = await request(base, '/v1/tasks', TOKEN, {
      task: { ...task, task_id: 'snapshot-cycle-duplicate-' + cycle }
    });
    assert.equal(duplicate.status, 200);
    assert.equal((await duplicate.json()).duplicate, true);
  }

  await hub.close();
});
