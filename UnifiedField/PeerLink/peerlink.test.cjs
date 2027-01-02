'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
const { createPeerLinkHub } = require('./peerlink-hub.cjs');
const { generateEd25519KeyPair, createSignedPacket, InMemoryChainStore, FileChainStore } = require('../QuantumLab/signed-packet-auth.cjs');
const { PeerLinkKeyRegistry, PeerLinkTrustStore } = require('./peerlink-key-registry.cjs');
const { PeerLinkTaskSigner } = require('./peerlink-task-signer.cjs');
const { validatePeerLinkUrl } = require('./peerlink-client.cjs');
const { createPeerLinkAgent, validateBaseUrl } = require('./peerlink-agent.cjs');

const TOKEN = 'peerlink-test-token-' + 'x'.repeat(40);
const PEER = 'arm64-test-node';

async function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-peerlink-'));
  const journalPath = path.join(dir, 'events.jsonl');
  const auditLogPath = path.join(dir, 'audit.jsonl');
  const hub = createPeerLinkHub({ token: TOKEN, host: '127.0.0.1', port: 0, journalPath, auditLogPath, ...options });
  const address = await hub.listen();
  const base = 'http://127.0.0.1:' + address.port + '/';
  t.after(async () => {
    await hub.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { hub, base, journalPath, auditLogPath, dir };
}

function request(base, route, token, body, method = 'POST') {
  return fetch(new URL(route, base), {
    method,
    headers: { authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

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
    protocol_version: 1, peer_id: PEER, client_nonce: nonce, capabilities: ['inference.chat']
  });
  assert.equal(bad.status, 401);
  const good = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 1, peer_id: PEER, client_nonce: nonce, capabilities: ['inference.chat']
  });
  const data = await good.json();
  assert.equal(good.status, 200);
  assert.equal(data.client_nonce, nonce);
  assert.equal(data.protocol_version, 1);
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
  const conflict = await request(base, '/v1/tasks', TOKEN, {
    task: { ...task, task_id: 'peerlink-task-2c', payload: { ...task.payload, messages: [{ role: 'user', content: 'different payload' }] } }
  });
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, 'task_idempotency_binding_conflict');
  const rejected = await request(base, '/v1/tasks', TOKEN, { task: { ...task, idempotency_key: 'peerlink-idem-0003', type: 'shell.exec' } });
  assert.equal(rejected.status, 400);
});


test('health exposes journal size, event count, and startup recovery duration', async t => {
  const state = await setup(t);
  const initialHealth = await fetch(new URL('/health', state.base));
  assert.equal(initialHealth.status, 200);
  const initial = await initialHealth.json();
  assert.equal(initial.journal_events, 0);
  assert.equal(initial.journal_bytes, 0);
  assert.equal(typeof initial.recovery_duration_ms, 'number');
  assert.ok(initial.recovery_duration_ms >= 0);

  const task = {
    task_id: 'journal-metrics-task', idempotency_key: 'journal-metrics-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'measure journal' }] }
  };
  const queued = await request(state.base, '/v1/tasks', TOKEN, { task });
  assert.equal(queued.status, 202);
  const afterAppend = await (await fetch(new URL('/health', state.base))).json();
  assert.equal(afterAppend.journal_events, 1);
  assert.equal(afterAppend.journal_bytes, fs.statSync(state.journalPath).size);
  assert.ok(afterAppend.journal_bytes > 0);

  await state.hub.close();
  const restarted = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath
  });
  const address = await restarted.listen();
  const restartedBase = 'http://127.0.0.1:' + address.port + '/';
  try {
    const recoveredHealth = await (await fetch(new URL('/health', restartedBase))).json();
    assert.equal(recoveredHealth.journal_events, 1);
    assert.equal(recoveredHealth.journal_bytes, fs.statSync(state.journalPath).size);
    assert.ok(recoveredHealth.recovery_duration_ms >= 0);
    assert.equal(recoveredHealth.queued_tasks, 1);
  } finally {
    await restarted.close();
  }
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
    protocol_version: 1, peer_id: 'unique-peer-node',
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
    protocol_version: 1, peer_id: 'result-bound-peer',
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
  assert.equal((await claimed.json()).task.task_id, 'result-bound-task');

  const oversized = await request(base, '/v1/peers/result', session.session_token, {
    peer_id: 'result-bound-peer', task_id: 'result-bound-task',
    ok: true, result: { response: 'x'.repeat(49 * 1024) }
  });
  assert.equal(oversized.status, 413);
  assert.equal((await oversized.json()).error, 'result_payload_too_large');

  const status = await fetch(new URL('/v1/tasks/result-bound-task', base), {
    headers: { authorization: 'Bearer ' + TOKEN }
  });
  assert.equal((await status.json()).task.status, 'LEASED');
});


test('expired leases cannot be renewed by a late heartbeat and are reassigned', async t => {
  let clock = 1_000_000;
  const { base } = await setup(t, { leaseMs: 10000, now: () => clock });
  async function register(peerId, nonce) {
    const response = await request(base, '/v1/peers/register', TOKEN, {
      protocol_version: 1, peer_id: peerId, client_nonce: nonce.repeat(32),
      capabilities: ['inference.chat']
    });
    assert.equal(response.status, 200);
    return (await response.json()).session_token;
  }
  const firstSession = await register('lease-worker-a', 'A');
  const queued = await request(base, '/v1/tasks', TOKEN, {
    task: {
      task_id: 'lease-heartbeat-expiry', idempotency_key: 'lease-heartbeat-expiry-01',
      type: 'inference.chat', payload: { model: 'model-x', messages: [{ role: 'user', content: 'lease test' }] }
    }
  });
  assert.equal(queued.status, 202);
  const claim = await request(base, '/v1/peers/poll', firstSession, { peer_id: 'lease-worker-a' });
  assert.equal((await claim.json()).task.task_id, 'lease-heartbeat-expiry');

  clock += 10001;
  const heartbeat = await request(base, '/v1/peers/heartbeat', firstSession, { peer_id: 'lease-worker-a' });
  assert.equal(heartbeat.status, 200);
  assert.equal((await heartbeat.json()).lease_extended, false);

  const secondSession = await register('lease-worker-b', 'B');
  const reassigned = await request(base, '/v1/peers/poll', secondSession, { peer_id: 'lease-worker-b' });
  assert.equal(reassigned.status, 200);
  assert.equal((await reassigned.json()).task.task_id, 'lease-heartbeat-expiry');
});

test('late results from an expired lease are rejected and the task is requeued', async t => {
  let clock = 2_000_000;
  const { base } = await setup(t, { leaseMs: 10000, now: () => clock });
  const registration = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 1, peer_id: 'lease-result-worker',
    client_nonce: 'C'.repeat(32), capabilities: ['inference.chat']
  });
  assert.equal(registration.status, 200);
  const session = await registration.json();
  const queued = await request(base, '/v1/tasks', TOKEN, {
    task: {
      task_id: 'lease-late-result', idempotency_key: 'lease-late-result-01',
      type: 'inference.chat', payload: { model: 'model-x', messages: [{ role: 'user', content: 'late result test' }] }
    }
  });
  assert.equal(queued.status, 202);
  const claim = await request(base, '/v1/peers/poll', session.session_token, {
    peer_id: 'lease-result-worker'
  });
  assert.equal((await claim.json()).task.task_id, 'lease-late-result');

  clock += 10001;
  const late = await request(base, '/v1/peers/result', session.session_token, {
    peer_id: 'lease-result-worker', task_id: 'lease-late-result',
    ok: true, result: { response: 'must not be accepted' }
  });
  assert.equal(late.status, 409);
  assert.equal((await late.json()).error, 'task_lease_expired');

  const status = await fetch(new URL('/v1/tasks/lease-late-result', base), {
    headers: { authorization: 'Bearer ' + TOKEN }
  });
  assert.equal((await status.json()).task.status, 'QUEUED');
});


test('hub restart requeues an interrupted lease and restores idempotency state', async t => {
  const state = await setup(t, { leaseMs: 10000 });
  const registration = await request(state.base, '/v1/peers/register', TOKEN, {
    protocol_version: 1, peer_id: 'restart-owner', client_nonce: 'R'.repeat(32),
    capabilities: ['inference.chat']
  });
  assert.equal(registration.status, 200);
  const owner = await registration.json();

  const task = {
    task_id: 'restart-interrupted-lease', idempotency_key: 'restart-interrupted-01',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'survive hub restart' }] }
  };
  const queued = await request(state.base, '/v1/tasks', TOKEN, { task });
  assert.equal(queued.status, 202);
  const claimed = await request(state.base, '/v1/peers/poll', owner.session_token, {
    peer_id: 'restart-owner'
  });
  assert.equal((await claimed.json()).task.task_id, task.task_id);

  await state.hub.close();
  const restarted = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath
  });
  const address = await restarted.listen();
  const base = 'http://127.0.0.1:' + address.port + '/';
  try {
    const duplicate = await request(base, '/v1/tasks', TOKEN, {
      task: { ...task, task_id: 'restart-duplicate-id' }
    });
    assert.equal(duplicate.status, 200);
    assert.equal((await duplicate.json()).duplicate, true);
    const newRegistration = await request(base, '/v1/peers/register', TOKEN, {
      protocol_version: 1, peer_id: 'restart-recovery-worker',
      client_nonce: 'S'.repeat(32), capabilities: ['inference.chat']
    });
    assert.equal(newRegistration.status, 200);
    const worker = await newRegistration.json();
    const recovered = await request(base, '/v1/peers/poll', worker.session_token, {
      peer_id: 'restart-recovery-worker'
    });
    assert.equal(recovered.status, 200);
    assert.equal((await recovered.json()).task.task_id, task.task_id);
  } finally {
    await restarted.close();
  }
});

test('concurrent workers cannot claim the same task and stale owner cannot submit after reassignment', async t => {
  let clock = 3_000_000;
  const { base } = await setup(t, { leaseMs: 10000, now: () => clock });
  async function register(peerId, nonce) {
    const response = await request(base, '/v1/peers/register', TOKEN, {
      protocol_version: 1, peer_id: peerId, client_nonce: nonce.repeat(32),
      capabilities: ['inference.chat']
    });
    assert.equal(response.status, 200);
    return response.json();
  }
  const [workerA, workerB] = await Promise.all([
    register('race-worker-a', 'A'),
    register('race-worker-b', 'B')
  ]);
  const task = {
    task_id: 'race-claim-task', idempotency_key: 'race-claim-idem-01',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'one owner only' }] }
  };
  const queued = await request(base, '/v1/tasks', TOKEN, { task });
  assert.equal(queued.status, 202);

  const claims = await Promise.all([
    request(base, '/v1/peers/poll', workerA.session_token, { peer_id: 'race-worker-a' }),
    request(base, '/v1/peers/poll', workerB.session_token, { peer_id: 'race-worker-b' })
  ]);
  const claimBodies = await Promise.all(claims.map(response => response.json()));
  const winners = claimBodies.filter(body => body.task && body.task.task_id === task.task_id);
  assert.equal(winners.length, 1);
  const winnerIndex = claimBodies.findIndex(body => body.task && body.task.task_id === task.task_id);
  assert.notEqual(winnerIndex, -1);
  const owner = winnerIndex === 0 ? 'race-worker-a' : 'race-worker-b';
  const stale = owner === 'race-worker-a' ? workerB : workerA;
  const stalePeerId = owner === 'race-worker-a' ? 'race-worker-b' : 'race-worker-a';
  const idleWorker = await request(base, '/v1/peers/poll', stale.session_token, {
    peer_id: stalePeerId
  });
  assert.equal((await idleWorker.json()).idle, true);

  // Let the winning lease expire. The other worker's next poll reclaims it.
  clock += 10001;
  const reassigned = await request(base, '/v1/peers/poll', stale.session_token, {
    peer_id: stalePeerId
  });
  assert.equal(reassigned.status, 200);
  assert.equal((await reassigned.json()).task.task_id, task.task_id);

  const lateResult = await request(base, '/v1/peers/result', owner === 'race-worker-a'
    ? workerA.session_token : workerB.session_token, {
    peer_id: owner, task_id: task.task_id, ok: true,
    result: { response: 'stale owner must not complete' }
  });
  assert.equal(lateResult.status, 409);
  assert.equal((await lateResult.json()).error, 'task_lease_not_owned');

  const accepted = await request(base, '/v1/peers/result', stale.session_token, {
    peer_id: stalePeerId, task_id: task.task_id, ok: true,
    result: { response: 'current owner completed task' }
  });
  assert.equal(accepted.status, 200);
  const status = await fetch(new URL('/v1/tasks/' + task.task_id, base), {
    headers: { authorization: 'Bearer ' + TOKEN }
  });
  const view = await status.json();
  assert.equal(view.task.status, 'COMPLETED');
  assert.equal(view.task.result.response, 'current owner completed task');
});



test('failed journal append does not strand a task in an unpersisted lease', async t => {
  let clock = 4_000_000;
  const { base } = await setup(t, { leaseMs: 10000, now: () => clock });
  const registration = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 1, peer_id: 'append-failure-worker',
    client_nonce: 'W'.repeat(32), capabilities: ['inference.chat']
  });
  assert.equal(registration.status, 200);
  const worker = await registration.json();

  const queued = await request(base, '/v1/tasks', TOKEN, {
    task: {
      task_id: 'append-failure-task', idempotency_key: 'append-failure-idem',
      type: 'inference.chat',
      payload: { model: 'model-x', messages: [{ role: 'user', content: 'must remain queued' }] }
    }
  });
  assert.equal(queued.status, 202);

  const originalWriteSync = fs.writeSync;
  let injected = false;
  let failedPoll;
  try {
    fs.writeSync = function (...args) {
      if (!injected) {
        injected = true;
        throw new Error('injected journal append failure');
      }
      return originalWriteSync.apply(this, args);
    };
    failedPoll = await request(base, '/v1/peers/poll', worker.session_token, {
      peer_id: 'append-failure-worker'
    });
  } finally {
    fs.writeSync = originalWriteSync;
  }

  assert.equal(injected, true);
  assert.equal(failedPoll.status, 400);
  const retry = await request(base, '/v1/peers/poll', worker.session_token, {
    peer_id: 'append-failure-worker'
  });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).task.task_id, 'append-failure-task');
});


test('duplicate result submissions cannot overwrite an already committed terminal result', async t => {
  const { base, journalPath } = await setup(t);
  const registration = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 1, peer_id: 'duplicate-result-worker',
    client_nonce: 'D'.repeat(32), capabilities: ['inference.chat']
  });
  assert.equal(registration.status, 200);
  const worker = await registration.json();
  const task = {
    task_id: 'duplicate-result-task', idempotency_key: 'duplicate-result-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'one terminal result' }] }
  };
  assert.equal((await request(base, '/v1/tasks', TOKEN, { task })).status, 202);
  const claim = await request(base, '/v1/peers/poll', worker.session_token, {
    peer_id: 'duplicate-result-worker'
  });
  assert.equal((await claim.json()).task.task_id, task.task_id);

  const first = await request(base, '/v1/peers/result', worker.session_token, {
    peer_id: 'duplicate-result-worker', task_id: task.task_id,
    ok: true, result: { response: 'first committed result' }
  });
  assert.equal(first.status, 200);

  const duplicate = await request(base, '/v1/peers/result', worker.session_token, {
    peer_id: 'duplicate-result-worker', task_id: task.task_id,
    ok: true, result: { response: 'late duplicate must not overwrite' }
  });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).error, 'task_lease_not_owned');

  const status = await fetch(new URL('/v1/tasks/' + task.task_id, base), {
    headers: { authorization: 'Bearer ' + TOKEN }
  });
  const view = await status.json();
  assert.equal(view.task.status, 'COMPLETED');
  assert.deepEqual(view.task.result, { response: 'first committed result' });
  const resultEvents = fs.readFileSync(journalPath, 'utf8').trim().split(/\r?\n/)
    .map(line => JSON.parse(line)).filter(event => event.kind === 'task_result');
  assert.equal(resultEvents.length, 1);
});

test('failed result journal append leaves the lease retryable and does not expose completion', async t => {
  const { base } = await setup(t);
  const registration = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 1, peer_id: 'result-append-failure-worker',
    client_nonce: 'F'.repeat(32), capabilities: ['inference.chat']
  });
  assert.equal(registration.status, 200);
  const worker = await registration.json();
  const task = {
    task_id: 'result-append-failure-task', idempotency_key: 'result-append-failure-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'retry after persistence error' }] }
  };
  assert.equal((await request(base, '/v1/tasks', TOKEN, { task })).status, 202);
  const claim = await request(base, '/v1/peers/poll', worker.session_token, {
    peer_id: 'result-append-failure-worker'
  });
  assert.equal((await claim.json()).task.task_id, task.task_id);

  const originalWriteSync = fs.writeSync;
  let injected = false;
  let failedResult;
  try {
    fs.writeSync = function (...args) {
      if (!injected) {
        injected = true;
        throw new Error('injected task-result journal append failure');
      }
      return originalWriteSync.apply(this, args);
    };
    failedResult = await request(base, '/v1/peers/result', worker.session_token, {
      peer_id: 'result-append-failure-worker', task_id: task.task_id,
      ok: true, result: { response: 'persist before commit' }
    });
  } finally {
    fs.writeSync = originalWriteSync;
  }

  assert.equal(injected, true);
  assert.equal(failedResult.status, 400);
  const afterFailure = await fetch(new URL('/v1/tasks/' + task.task_id, base), {
    headers: { authorization: 'Bearer ' + TOKEN }
  });
  assert.equal((await afterFailure.json()).task.status, 'LEASED');

  const retry = await request(base, '/v1/peers/result', worker.session_token, {
    peer_id: 'result-append-failure-worker', task_id: task.task_id,
    ok: true, result: { response: 'persist before commit' }
  });
  assert.equal(retry.status, 200);
  const completed = await fetch(new URL('/v1/tasks/' + task.task_id, base), {
    headers: { authorization: 'Bearer ' + TOKEN }
  });
  const view = await completed.json();
  assert.equal(view.task.status, 'COMPLETED');
  assert.deepEqual(view.task.result, { response: 'persist before commit' });
});

test('journal replay preserves terminal results, recovers interrupted work, and remains stable across repeated restarts', async t => {
  const state = await setup(t);
  const registration = await request(state.base, '/v1/peers/register', TOKEN, {
    protocol_version: 1, peer_id: 'crash-recovery-owner',
    client_nonce: 'T'.repeat(32), capabilities: ['inference.chat']
  });
  assert.equal(registration.status, 200);
  const owner = await registration.json();

  const completedTask = {
    task_id: 'crash-terminal-task', idempotency_key: 'crash-terminal-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'terminal result survives' }] }
  };
  const interruptedTask = {
    task_id: 'crash-interrupted-task', idempotency_key: 'crash-interrupted-idem',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'interrupted work recovers' }] }
  };

  for (const task of [completedTask, interruptedTask]) {
    const response = await request(state.base, '/v1/tasks', TOKEN, { task });
    assert.equal(response.status, 202);
  }

  const firstClaim = await request(state.base, '/v1/peers/poll', owner.session_token, {
    peer_id: 'crash-recovery-owner'
  });
  assert.equal((await firstClaim.json()).task.task_id, completedTask.task_id);
  const result = await request(state.base, '/v1/peers/result', owner.session_token, {
    peer_id: 'crash-recovery-owner', task_id: completedTask.task_id,
    ok: true, result: { response: 'durable terminal output' }
  });
  assert.equal(result.status, 200);

  const secondClaim = await request(state.base, '/v1/peers/poll', owner.session_token, {
    peer_id: 'crash-recovery-owner'
  });
  assert.equal((await secondClaim.json()).task.task_id, interruptedTask.task_id);

  await state.hub.close();
  let restarted = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath
  });
  let address = await restarted.listen();
  let base = 'http://127.0.0.1:' + address.port + '/';
  try {
    const terminalStatus = await fetch(new URL('/v1/tasks/' + completedTask.task_id, base), {
      headers: { authorization: 'Bearer ' + TOKEN }
    });
    const terminalView = await terminalStatus.json();
    assert.equal(terminalStatus.status, 200);
    assert.equal(terminalView.task.status, 'COMPLETED');
    assert.deepEqual(terminalView.task.result, { response: 'durable terminal output' });

    const recoveryRegistration = await request(base, '/v1/peers/register', TOKEN, {
      protocol_version: 1, peer_id: 'crash-recovery-worker-1',
      client_nonce: 'U'.repeat(32), capabilities: ['inference.chat']
    });
    assert.equal(recoveryRegistration.status, 200);
    const recoveryWorker = await recoveryRegistration.json();
    const recovered = await request(base, '/v1/peers/poll', recoveryWorker.session_token, {
      peer_id: 'crash-recovery-worker-1'
    });
    assert.equal((await recovered.json()).task.task_id, interruptedTask.task_id);

    // A second restart must reconstruct one logical queued task, not duplicate work.
    await restarted.close();
    restarted = createPeerLinkHub({
      token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath
    });
    address = await restarted.listen();
    base = 'http://127.0.0.1:' + address.port + '/';

    const secondRecoveryRegistration = await request(base, '/v1/peers/register', TOKEN, {
      protocol_version: 1, peer_id: 'crash-recovery-worker-2',
      client_nonce: 'V'.repeat(32), capabilities: ['inference.chat']
    });
    assert.equal(secondRecoveryRegistration.status, 200);
    const secondWorker = await secondRecoveryRegistration.json();
    const onlyClaim = await request(base, '/v1/peers/poll', secondWorker.session_token, {
      peer_id: 'crash-recovery-worker-2'
    });
    assert.equal((await onlyClaim.json()).task.task_id, interruptedTask.task_id);
    const noDuplicate = await request(base, '/v1/peers/poll', secondWorker.session_token, {
      peer_id: 'crash-recovery-worker-2'
    });
    assert.equal((await noDuplicate.json()).idle, true);
  } finally {
    await restarted.close();
  }
});

test('journal replay fails closed on a truncated or corrupt non-empty record', async t => {
  const state = await setup(t);
  const queued = await request(state.base, '/v1/tasks', TOKEN, {
    task: {
      task_id: 'journal-valid-prefix', idempotency_key: 'journal-valid-prefix-idem',
      type: 'inference.chat',
      payload: { model: 'model-x', messages: [{ role: 'user', content: 'valid prefix' }] }
    }
  });
  assert.equal(queued.status, 202);
  await state.hub.close();

  const validJournal = fs.readFileSync(state.journalPath, 'utf8');
  for (const malformedTail of ['{"kind":"task_claimed","task_id":', '{"kind": "task_queued", broken}\n']) {
    fs.writeFileSync(state.journalPath, validJournal + malformedTail, 'utf8');
    const corruptHub = createPeerLinkHub({
      token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath
    });
    await assert.rejects(
      corruptHub.listen(),
      /PeerLink journal is corrupt at line 2; refusing unsafe replay/
    );
    assert.equal(fs.readFileSync(state.journalPath, 'utf8'), validJournal + malformedTail);
  }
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


test('checksummed snapshot compacts the journal and replays only post-snapshot events', async t => {
  const state = await setup(t);
  const registration = await request(state.base, '/v1/peers/register', TOKEN, {
    protocol_version: 1, peer_id: 'snapshot-worker',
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
  assert.equal((await claim.json()).task.task_id, completedTask.task_id);
  assert.equal((await request(state.base, '/v1/peers/result', worker.session_token, {
    peer_id: 'snapshot-worker', task_id: completedTask.task_id,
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
      protocol_version: 1, peer_id: 'snapshot-recovery-worker',
      client_nonce: 'P'.repeat(32), capabilities: ['inference.chat']
    });
    const recoveredWorker = await newRegistration.json();
    const first = await request(base, '/v1/peers/poll', recoveredWorker.session_token, {
      peer_id: 'snapshot-recovery-worker'
    });
    assert.equal((await first.json()).task.task_id, queuedTask.task_id);
    const second = await request(base, '/v1/peers/poll', recoveredWorker.session_token, {
      peer_id: 'snapshot-recovery-worker'
    });
    assert.equal((await second.json()).task.task_id, leasedTask.task_id);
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
  const corruptHub = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath: state.journalPath
  });
  await assert.rejects(corruptHub.listen(), /snapshot checksum mismatch/);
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

test('PeerLink client preserves deterministic task IDs and idempotency keys', async () => {
  const { invokePeerLinkRuntime } = require('./peerlink-client.cjs');
  const taskId = 'hf-hive:' + 'a'.repeat(64);
  const idempotencyKey = 'hf-hive:' + 'a'.repeat(64);
  let submitted;
  const result = await invokePeerLinkRuntime({
    agent: { id: 'deterministic-reviewer', objective: 'Verify stable dispatch.' },
    goal: 'Use stable identity.',
    model: 'heavenzfire-qwen',
    peerLinkUrl: 'http://127.0.0.1:18990',
    peerLinkToken: TOKEN,
    taskId,
    idempotencyKey,
    timeoutMs: 5000,
    pollIntervalMs: 1,
    fetchImpl: async (url, init) => {
      const parsed = new URL(url);
      if (parsed.pathname === '/v1/tasks') {
        submitted = JSON.parse(init.body).task;
        return Response.json({ ok: true, task: { task_id: taskId } }, { status: 202 });
      }
      return Response.json({ ok: true, task: {
        status: 'COMPLETED',
        result: { model: 'heavenzfire-qwen', response: 'Stable dispatch confirmed.' }
      } });
    }
  });
  assert.equal(submitted.task_id, taskId);
  assert.equal(submitted.idempotency_key, idempotencyKey);
  assert.equal(result.providerRequestId, taskId);
  assert.equal(result.output, 'Stable dispatch confirmed.');
});



test('Windows bridge enforces loopback-only listeners', () => {
  const { loopbackHost } = require('./peerlink-windows.cjs');
  assert.equal(loopbackHost(undefined, 'test'), '127.0.0.1');
  assert.equal(loopbackHost('127.0.0.1', 'test'), '127.0.0.1');
  assert.equal(loopbackHost('::1', 'test'), '::1');
  assert.throws(() => loopbackHost('0.0.0.0', 'peerlink_host'), /peerlink_host_must_bind_loopback/);
  assert.throws(() => loopbackHost('192.168.1.20', 'orchestrator_host'), /orchestrator_host_must_bind_loopback/);
});


test('PeerLink health defaults worker isolation attestation to false', async t => {
  const { base } = await setup(t);
  const response = await fetch(new URL('/health', base));
  const health = await response.json();
  assert.equal(health.worker_isolation_attested, false);
});

test('PeerLink health exposes explicit operator worker isolation attestation', async t => {
  const { base } = await setup(t, { workerIsolationAttested: true });
  const response = await fetch(new URL('/health', base));
  const health = await response.json();
  assert.equal(health.worker_isolation_attested, true);
});


test('PeerLink can require signed task proposals and rejects missing, altered and replayed packets', async t => {
  const pair = generateEd25519KeyPair();
  const keyId = 'controller-key-1';
  const senderId = 'controller-main';
  const chainId = 'peerlink-controller';
  const store = new InMemoryChainStore();
  const keyring = {
    [JSON.stringify([senderId, keyId])]: { publicKey: pair.publicKey, chainId, epoch: 1 }
  };
  const { base } = await setup(t, {
    requireSignedPackets: true,
    packetAuth: { keyring, store, senderId, chainId }
  });
  const task = {
    task_id: 'signed-peerlink-task-1',
    idempotency_key: 'signed-peerlink-idem-001',
    type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'signed task' }], max_tokens: 32, temperature: 0.2 }
  };
  const missing = await request(base, '/v1/tasks', TOKEN, { task });
  assert.equal(missing.status, 401);
  assert.equal((await missing.json()).error, 'signed_task_packet_required');

  const packet = createSignedPacket({
    chainId, epoch: 1, senderId, keyId, seq: 1, prevHash: null,
    packetType: 'TASK_PROPOSAL', payload: { task }, issuedAt: Date.now(), privateKey: pair.privateKey
  });
  const altered = { ...packet, payload: { task: { ...task, task_id: 'forged-task' } } };
  const tampered = await request(base, '/v1/tasks', TOKEN, { task, signed_packet: altered });
  assert.equal(tampered.status, 401);
  assert.equal((await tampered.json()).error, 'signed_task_packet_binding_invalid');

  const accepted = await request(base, '/v1/tasks', TOKEN, { task, signed_packet: packet });
  assert.equal(accepted.status, 202);
  const duplicate = await request(base, '/v1/tasks', TOKEN, { task, signed_packet: packet });
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).duplicate, true);

  const replayTask = { ...task, task_id: 'signed-peerlink-replay', idempotency_key: 'signed-peerlink-idem-replay' };
  const replayPacket = createSignedPacket({
    chainId, epoch: 1, senderId, keyId, seq: 1, prevHash: null,
    packetType: 'TASK_PROPOSAL', payload: { task: replayTask }, issuedAt: Date.now(), privateKey: pair.privateKey
  });
  const replay = await request(base, '/v1/tasks', TOKEN, { task: replayTask, signed_packet: replayPacket });
  assert.equal(replay.status, 401);
  assert.match((await replay.json()).error, /replay_rollback_or_fork_detected/);

  const nextTask = { ...task, task_id: 'signed-peerlink-task-2', idempotency_key: 'signed-peerlink-idem-002' };
  const nextPacket = createSignedPacket({
    chainId, epoch: 1, senderId, keyId, seq: 2, prevHash: packet.packet_hash,
    packetType: 'TASK_PROPOSAL', payload: { task: nextTask }, issuedAt: Date.now(), privateKey: pair.privateKey
  });
  const next = await request(base, '/v1/tasks', TOKEN, { task: nextTask, signed_packet: nextPacket });
  assert.equal(next.status, 202);
});

test('PeerLink refuses signed-packet-required mode without a trust store', () => {
  assert.throws(() => createPeerLinkHub({
    token: TOKEN, auditLogPath: path.join(os.tmpdir(), 'peerlink-no-trust-audit.jsonl'), requireSignedPackets: true
  }), /signed_packet_auth_configuration_required/);
});

test('PeerLink client fails closed without a signer when signed packets are required', async () => {
  const { invokePeerLinkRuntime } = require('./peerlink-client.cjs');
  await assert.rejects(() => invokePeerLinkRuntime({
    agent: { id: 'signed-reviewer', objective: 'Review authenticated task transport.' },
    goal: 'Test fail-closed signer requirement.',
    model: 'model-x', peerLinkUrl: 'http://127.0.0.1:18990',
    peerLinkToken: TOKEN, requireSignedPackets: true,
    fetchImpl: async () => { throw new Error('network_should_not_be_called'); }
  }), /peerlink_signed_packet_signer_required/);
});

test('PeerLink client includes an injected signed packet with its exact submitted task', async () => {
  const { invokePeerLinkRuntime } = require('./peerlink-client.cjs');
  let submitted;
  const result = await invokePeerLinkRuntime({
    agent: { id: 'signed-reviewer', objective: 'Review authenticated task transport.' },
    goal: 'Test signed packet forwarding.',
    model: 'model-x', peerLinkUrl: 'http://127.0.0.1:18990',
    peerLinkToken: TOKEN, requireSignedPackets: true,
    signTaskPacket: async task => ({ packet_type: 'TASK_PROPOSAL', payload: { task }, signature: 'test-only' }),
    timeoutMs: 5000, pollIntervalMs: 1,
    fetchImpl: async (url, init) => {
      const parsed = new URL(url);
      if (parsed.pathname === '/v1/tasks') {
        submitted = JSON.parse(init.body);
        return Response.json({ ok: true, task: { task_id: submitted.task.task_id } }, { status: 202 });
      }
      return Response.json({ ok: true, task: {
        status: 'COMPLETED', result: { model: 'model-x', response: 'signed forwarding works' }
      } });
    }
  });
  assert.equal(submitted.signed_packet.packet_type, 'TASK_PROPOSAL');
  assert.deepEqual(submitted.signed_packet.payload.task, submitted.task);
  assert.equal(result.output, 'signed forwarding works');
});


test('PeerLink hub, durable trust store and task signer complete signed retry/ack sequence', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-peerlink-e2e-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const keys = new Map();
  const custody = {
    async createKeyPair() {
      const pair = generateEd25519KeyPair(), handle = crypto.randomUUID();
      keys.set(handle, crypto.createPrivateKey(pair.privateKey));
      return { publicKey: pair.publicKey, keyHandle: handle };
    },
    sign(handle, bytes) {
      const key = keys.get(handle);
      if (!key) throw new Error('custody_key_handle_not_found');
      return crypto.sign(null, bytes, key);
    },
    async destroy(handle) { keys.delete(handle); }
  };
  const registryPath = path.join(dir, 'trusted-keys.json');
  const registry = new PeerLinkKeyRegistry({ filePath: registryPath, custodyProvider: custody });
  await registry.rotate({ senderId: 'unified-field-orchestrator', chainId: 'heavenzfire-peerlink-controller' });
  const trustStore = new PeerLinkTrustStore({ filePath: registryPath });
  const replayStore = new FileChainStore({ filePath: path.join(dir, 'replay.jsonl') });
  const { base } = await setup(t, {
    requireSignedPackets: true,
    packetAuth: {
      keyring: () => trustStore.keyring(), store: replayStore,
      senderId: 'unified-field-orchestrator', chainId: 'heavenzfire-peerlink-controller'
    }
  });
  const statePath = path.join(dir, 'outbound.json');
  let signer = new PeerLinkTaskSigner({
    registry, senderId: 'unified-field-orchestrator',
    chainId: 'heavenzfire-peerlink-controller', statePath
  });
  const task = {
    task_id: 'e2e-task-1', idempotency_key: 'e2e-idempotency-0001', type: 'inference.chat',
    payload: { model: 'model-x', messages: [{ role: 'user', content: 'end-to-end signed packet' }], max_tokens: 32, temperature: 0.2 }
  };
  const packet = signer.signTaskPacket(task);
  const accepted = await request(base, '/v1/tasks', TOKEN, { task, signed_packet: packet });
  assert.equal(accepted.status, 202);
  signer.close();

  signer = new PeerLinkTaskSigner({
    registry, senderId: 'unified-field-orchestrator',
    chainId: 'heavenzfire-peerlink-controller', statePath
  });
  const retry = signer.signTaskPacket(task);
  assert.equal(retry.packet_hash, packet.packet_hash);
  const duplicate = await request(base, '/v1/tasks', TOKEN, { task, signed_packet: retry });
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).duplicate, true);
  assert.equal(signer.acknowledge(retry), true);

  const nextTask = { ...task, task_id: 'e2e-task-2', idempotency_key: 'e2e-idempotency-0002' };
  const nextPacket = signer.signTaskPacket(nextTask);
  assert.equal(nextPacket.seq, 2);
  assert.equal(nextPacket.prev_hash, packet.packet_hash);
  const next = await request(base, '/v1/tasks', TOKEN, { task: nextTask, signed_packet: nextPacket });
  assert.equal(next.status, 202);
  assert.equal(signer.acknowledge(nextPacket), true);
  signer.close();
  replayStore.close();
  registry.close();
});


test('strict local-only mode blocks remote PeerLink client and hub endpoints', () => {
  const previous = process.env.HF_EGRESS_STRICT_LOCAL_ONLY;
  process.env.HF_EGRESS_STRICT_LOCAL_ONLY = 'true';
  try {
    assert.equal(validatePeerLinkUrl('http://127.0.0.1:18990/').hostname, '127.0.0.1');
    assert.throws(() => validatePeerLinkUrl('https://peer.example.org/'), /must_be_loopback/);
    assert.throws(() => validateBaseUrl('https://peer.example.org/'), /must_be_loopback/);
    assert.throws(() => createPeerLinkHub({ token: TOKEN, host: '0.0.0.0' }), /must_be_loopback/);
  } finally {
    if (previous === undefined) delete process.env.HF_EGRESS_STRICT_LOCAL_ONLY;
    else process.env.HF_EGRESS_STRICT_LOCAL_ONLY = previous;
  }
});

test('signed task journal fsync before replay commit is recovered after simulated crash', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-peerlink-reconcile-'));
  let registry, replayStore, replayStoreAfterRestart, hub, recoveredHub, tamperedStore, tamperedHub;
  t.after(async () => {
    try { if (hub) await hub.close(); } catch {}
    try { if (recoveredHub) await recoveredHub.close(); } catch {}
    try { if (tamperedHub) await tamperedHub.close(); } catch {}
    try { if (replayStore) replayStore.close(); } catch {}
    try { if (replayStoreAfterRestart) replayStoreAfterRestart.close(); } catch {}
    try { if (tamperedStore) tamperedStore.close(); } catch {}
    try { if (registry) registry.close(); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const keys = new Map();
  const custody = {
    async createKeyPair() {
      const pair = generateEd25519KeyPair(), handle = crypto.randomUUID();
      keys.set(handle, crypto.createPrivateKey(pair.privateKey));
      return { publicKey: pair.publicKey, keyHandle: handle };
    },
    sign(handle, bytes) {
      const key = keys.get(handle);
      if (!key) throw new Error('custody_key_handle_not_found');
      return crypto.sign(null, bytes, key);
    },
    async destroy(handle) { keys.delete(handle); }
  };
  const senderId = 'recovery-controller', chainId = 'recovery-chain';
  const registryPath = path.join(dir, 'trusted-keys.json');
  const replayPath = path.join(dir, 'replay.jsonl');
  const journalPath = path.join(dir, 'tasks.jsonl');
  const auditLogPath = path.join(dir, 'audit.jsonl');
  registry = new PeerLinkKeyRegistry({ filePath: registryPath, custodyProvider: custody });
  await registry.rotate({ senderId, chainId });
  const trustStore = new PeerLinkTrustStore({ filePath: registryPath });
  replayStore = new FileChainStore({ filePath: replayPath });

  let failOnce = true;
  const accept = replayStore.accept.bind(replayStore);
  replayStore.accept = async record => {
    if (failOnce) {
      failOnce = false;
      throw new Error('simulated replay-store disk failure after task journal fsync');
    }
    return accept(record);
  };

  hub = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath, auditLogPath, requireSignedPackets: true,
    packetAuth: { keyring: () => trustStore.keyring(), store: replayStore, senderId, chainId }
  });
  const address = await hub.listen();
  const base = 'http://127.0.0.1:' + address.port + '/';
  const task = {
    task_id: 'recovery-task-1', idempotency_key: 'recovery-idempotency-0001',
    type: 'inference.chat', payload: { model: 'local-model', messages: [{ role: 'user', content: 'recovery test' }], max_tokens: 256, temperature: 0.2 }
  };
  const packet = registry.signPacket({
    senderId, chainId, seq: 1, prevHash: null,
    payload: { task: { task_id: task.task_id, idempotency_key: task.idempotency_key, type: task.type, payload: task.payload } },
    issuedAt: Date.now()
  });
  const accepted = await request(base, '/v1/tasks', TOKEN, { task, signed_packet: packet });
  const body = await accepted.json();
  assert.equal(accepted.status, 202, 'signed task was rejected: ' + JSON.stringify(body));
  assert.equal(body.replay_reconciliation_pending, true);
  assert.equal(replayStore.snapshot().length, 0);
  assert.match(fs.readFileSync(journalPath, 'utf8'), /signed_packet/);
  const degradedHealth = await fetch(new URL('/health', base));
  assert.equal(degradedHealth.status, 503);
  assert.equal((await degradedHealth.json()).signed_task_replay_reconciliation_pending, true);

  await hub.close();
  hub = null;
  replayStore.close();
  replayStore = null;
  replayStoreAfterRestart = new FileChainStore({ filePath: replayPath });
  recoveredHub = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath, auditLogPath, requireSignedPackets: true,
    packetAuth: { keyring: () => trustStore.keyring(), store: replayStoreAfterRestart, senderId, chainId }
  });
  const recoveredAddress = await recoveredHub.listen();
  const recoveredBase = 'http://127.0.0.1:' + recoveredAddress.port + '/';
  assert.equal(replayStoreAfterRestart.snapshot()[0].seq, 1);
  const recoveredTask = await request(recoveredBase, '/v1/tasks/' + task.task_id, TOKEN, undefined, 'GET');
  assert.equal(recoveredTask.status, 200);
  assert.equal((await recoveredTask.json()).task.task_id, task.task_id);

  await recoveredHub.close();
  recoveredHub = null;
  replayStoreAfterRestart.close();
  replayStoreAfterRestart = null;
  const journalText = fs.readFileSync(journalPath, 'utf8');
  fs.writeFileSync(journalPath, journalText.replace('recovery test', 'tampered recovery payload'));
  tamperedStore = new FileChainStore({ filePath: replayPath });
  tamperedHub = createPeerLinkHub({
    token: TOKEN, host: '127.0.0.1', port: 0, journalPath, auditLogPath, requireSignedPackets: true,
    packetAuth: { keyring: () => trustStore.keyring(), store: tamperedStore, senderId, chainId }
  });
  await assert.rejects(tamperedHub.listen(), /signed_task_journal_signature_invalid/);
  try { await tamperedHub.close(); } catch {}
  tamperedHub = null;
  tamperedStore.close();
  tamperedStore = null;
});

test('real PeerLink worker failure propagates through the orchestrator client end to end', async t => {
  const { invokePeerLinkRuntime } = require('./peerlink-client.cjs');
  const { base } = await setup(t);
  const agentFetch = async (url, init) => {
    const parsed = new URL(url);
    if (parsed.port === '11800' && parsed.pathname === '/v1/chat/completions') {
      return Response.json({ error: 'inference_unavailable' }, { status: 503 });
    }
    return fetch(url, init);
  };
  const agent = createPeerLinkAgent({
    hubUrl: base, token: TOKEN, peerId: 'fault-injection-worker',
    inferenceUrl: 'http://127.0.0.1:11800', model: 'fault-fixture',
    fetchImpl: agentFetch
  });
  await agent.connect();

  const taskId = 'e2e-inference-failure-01';
  const resultPromise = invokePeerLinkRuntime({
    agent: { id: 'failure-reviewer', objective: 'Verify failed inference propagation.' },
    goal: 'Exercise the real PeerLink inference failure path.',
    model: 'fault-fixture', peerLinkUrl: base, peerLinkToken: TOKEN,
    taskId, idempotencyKey: 'e2e-inference-failure-01',
    timeoutMs: 5000, pollIntervalMs: 5
  });
  const workerPromise = (async () => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const outcome = await agent.runOnce();
      if (outcome.status === 'FAILED') return outcome;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw new Error('fault_injection_task_not_received');
  })();

  const [, worker] = await Promise.all([
    assert.rejects(resultPromise, /peerlink_worker_inference_http_error/),
    workerPromise
  ]);
  assert.equal(worker.status, 'FAILED');
  assert.equal(worker.task_id, taskId);
  const status = await fetch(new URL('/v1/tasks/' + taskId, base), {
    headers: { authorization: 'Bearer ' + TOKEN }
  });
  assert.equal(status.status, 200);
  const record = (await status.json()).task;
  assert.equal(record.status, 'FAILED');
  assert.equal(record.error, 'inference_http_error');
  assert.equal(record.peer_id, 'fault-injection-worker');
});

