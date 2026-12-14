'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createControlPlaneServer, planWorkload } = require('./control-plane.cjs');

function requestWithHost(base, host) {
  const url = new URL('/health', base);
  return new Promise((resolve, reject) => {
    const req = http.get({ hostname: '127.0.0.1', port: Number(url.port), path: '/health', headers: { Host: host } }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
  });
}

async function withServer(options, fn) {
  const app = createControlPlaneServer({ port: 0, token: 'test-token', ...options });
  const address = await app.listen();
  const base = 'http://127.0.0.1:' + address.port;
  try { await fn(base); } finally { await app.close(); }
}

test('refuses any bind address other than loopback', () => {
  assert.throws(() => createControlPlaneServer({ host: '0.0.0.0', token: 'x' }), /127.0.0.1/);
});

test('health reports loopback, OFFLINE, and execution disabled', async () => {
  await withServer({}, async base => {
    const response = await fetch(base + '/health');
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.bind, '127.0.0.1');
    assert.equal(body.mode, 'OFFLINE');
    assert.equal(body.execution_enabled, false);
  });
});

test('state endpoint requires bearer token', async () => {
  await withServer({}, async base => {
    assert.equal((await fetch(base + '/v1/state')).status, 401);
    const response = await fetch(base + '/v1/state', { headers: { authorization: 'Bearer test-token' } });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).state.mode, 'OFFLINE');
  });
});

test('offline mode is always available and clears online evidence', async () => {
  await withServer({ onlineVerifier: async () => ({ verified: true, checked_at: new Date().toISOString(), expires_at: Date.now() + 60000 }) }, async base => {
    const headers = { authorization: 'Bearer test-token', 'content-type': 'application/json' };
    assert.equal((await fetch(base + '/v1/mode', { method: 'POST', headers, body: JSON.stringify({ mode: 'ONLINE' }) })).status, 200);
    const offline = await fetch(base + '/v1/mode', { method: 'POST', headers, body: JSON.stringify({ mode: 'OFFLINE' }) });
    const state = (await offline.json()).state;
    assert.equal(state.mode, 'OFFLINE');
    assert.equal(state.online_evidence, null);
  });
});

test('online request fails closed when no independent verifier is configured', async () => {
  await withServer({}, async base => {
    const response = await fetch(base + '/v1/mode', {
      method: 'POST',
      headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'ONLINE' })
    });
    const body = await response.json();
    assert.equal(response.status, 409);
    assert.equal(body.error, 'online_verifier_not_configured');
    assert.equal(body.state.mode, 'OFFLINE');
  });
});

test('expired or unverifiable online evidence never enables online mode', async () => {
  await withServer({ onlineVerifier: async () => ({ verified: true, checked_at: new Date().toISOString(), expires_at: Date.now() - 1 }) }, async base => {
    const response = await fetch(base + '/v1/mode', {
      method: 'POST',
      headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'ONLINE' })
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).state.mode, 'OFFLINE');
  });
});

test('hybrid plan requires current verified quantum adapter and remains proposal-only', () => {
  assert.deepEqual(planWorkload({ requested_mode: 'HYBRID' }, []), {
    route: 'CLASSICAL_ONLY',
    reason: 'no_currently_verified_quantum_provider'
  });
  const provider = {
    kind: 'quantum',
    provider_id: 'qpu-test',
    interface_version: '1',
    verified: true,
    evidence_expires_at: Date.now() + 60000
  };
  const plan = planWorkload({ requested_mode: 'HYBRID' }, [provider]);
  assert.equal(plan.route, 'HYBRID_PROPOSAL');
  assert.equal(plan.requires_classical_baseline, true);
  assert.equal(plan.requires_human_approval, true);
});

test('unknown route and unsupported mode are rejected', async () => {
  await withServer({}, async base => {
    const headers = { authorization: 'Bearer test-token', 'content-type': 'application/json' };
    assert.equal((await fetch(base + '/missing', { headers })).status, 404);
    const response = await fetch(base + '/v1/mode', { method: 'POST', headers, body: JSON.stringify({ mode: 'MAGIC' }) });
    assert.equal(response.status, 400);
  });
});

test('online readiness expires back to OFFLINE on the next request', async () => {
  await withServer({ onlineVerifier: async () => ({ verified: true, checked_at: new Date().toISOString(), expires_at: Date.now() + 25 }) }, async base => {
    const headers = { authorization: 'Bearer test-token', 'content-type': 'application/json' };
    const enabled = await fetch(base + '/v1/mode', { method: 'POST', headers, body: JSON.stringify({ mode: 'ONLINE' }) });
    assert.equal(enabled.status, 200);
    await new Promise(resolve => setTimeout(resolve, 40));
    const stateResponse = await fetch(base + '/v1/state', { headers: { authorization: 'Bearer test-token' } });
    const state = (await stateResponse.json()).state;
    assert.equal(state.mode, 'OFFLINE');
    assert.equal(state.online_evidence, null);
  });
});

test('rejects non-loopback Host headers', async () => {
  await withServer({}, async base => {
    assert.equal(await requestWithHost(base, 'attacker.example'), 400);
  });
});

test('management API stays disabled when no control token is configured', async () => {
  await withServer({ token: '' }, async base => {
    const response = await fetch(base + '/v1/state');
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'control_token_not_configured');
  });
});
