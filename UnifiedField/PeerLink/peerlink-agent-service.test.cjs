'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createPeerLinkAgentService } = require('./peerlink-agent-service.cjs');

async function health(port) {
  const response = await fetch('http://127.0.0.1:' + port + '/health');
  assert.equal(response.status, 200);
  return response.json();
}

test('agent service exposes loopback liveness and reports connection state', async () => {
  let connected = false;
  let releaseRun;
  const agent = {
    peerId: 'local-test-worker',
    get connected() { return connected; },
    async connect() { connected = true; },
    run() { return new Promise(resolve => { releaseRun = resolve; }); },
    stop() { connected = false; if (releaseRun) releaseRun(); }
  };
  const service = createPeerLinkAgentService({ host: '127.0.0.1', port: 0, agent });
  const address = await service.listen();
  try {
    const ready = await health(address.port);
    assert.equal(ready.ok, true);
    assert.equal(ready.service, 'peerlink-agent');
    assert.equal(ready.peer_id, 'local-test-worker');
    assert.equal(ready.connected, true);
    assert.equal(ready.healthy, true);
    connected = false;
    const disconnected = await health(address.port);
    assert.equal(disconnected.ok, true);
    assert.equal(disconnected.connected, false);
    assert.equal(disconnected.healthy, false);
  } finally {
    await service.close();
  }
  assert.equal(service.stopping, true);
});

test('agent service retries registration after an initial hub failure', async () => {
  let attempts = 0;
  let connected = false;
  let releaseRun;
  const agent = {
    peerId: 'retry-test-worker',
    get connected() { return connected; },
    async connect() {
      attempts++;
      if (attempts === 1) throw Object.assign(new Error('hub_not_ready'), { code: 'hub_not_ready' });
      connected = true;
    },
    run() { return new Promise(resolve => { releaseRun = resolve; }); },
    stop() { connected = false; if (releaseRun) releaseRun(); }
  };
  const service = createPeerLinkAgentService({ host: '127.0.0.1', port: 0, retryDelayMs: 250, agent });
  const address = await service.listen();
  try {
    const deadline = Date.now() + 3000;
    let state;
    while (Date.now() < deadline) {
      state = await health(address.port);
      if (state.connected) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(state.connected, true);
    assert.ok(attempts >= 2);
  } finally {
    await service.close();
  }
});

test('agent service forwards a bounded timeout from its protected environment', async () => {
  const previous = process.env.HF_PEERLINK_TIMEOUT_MS;
  process.env.HF_PEERLINK_TIMEOUT_MS = '120000';
  let capturedTimeout;
  let releaseRun;
  const agent = {
    peerId: 'timeout-test-worker',
    connected: true,
    async connect() {},
    run() { return new Promise(resolve => { releaseRun = resolve; }); },
    stop() { if (releaseRun) releaseRun(); }
  };
  const service = createPeerLinkAgentService({
    host: '127.0.0.1',
    port: 0,
    createAgent: options => {
      capturedTimeout = options.timeoutMs;
      return agent;
    }
  });
  try {
    await service.listen();
    assert.equal(capturedTimeout, 120000);
  } finally {
    await service.close();
    if (previous === undefined) delete process.env.HF_PEERLINK_TIMEOUT_MS;
    else process.env.HF_PEERLINK_TIMEOUT_MS = previous;
  }
});

test('agent health listener rejects non-loopback binds', () => {
  assert.throws(
    () => createPeerLinkAgentService({ host: '0.0.0.0', agent: { connected: false } }),
    /must_bind_loopback/
  );
});
