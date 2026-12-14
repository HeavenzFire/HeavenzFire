'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { HybridBridgePolicy } = require('./hybrid-bridge-policy.cjs');

const NOW = Date.parse('2026-12-11T18:00:00.000Z');
const local = { id: 'ollama-local', kind: 'local', endpoint: 'http://127.0.0.1:11434', model: 'qwen2.5:0.5b' };
const online = { id: 'approved-cloud', kind: 'online', endpoint: 'https://api.example-ai.com/v1', model: 'example-model', credentialEnv: 'EXAMPLE_AI_KEY' };
const consent = {
  id: 'grant-001', status: 'active', subject: 'local-user', providerId: 'approved-cloud',
  action: 'inference', purpose: 'user-requested-answer',
  dataClasses: ['user-prompt'], expiresAt: '2026-12-11T19:00:00.000Z'
};
const payload = { messages: [{ role: 'user', content: 'hello' }] };

function setup(adapters = {}) {
  const events = [];
  const policy = new HybridBridgePolicy({
    onlineHostAllowlist: ['api.example-ai.com'],
    adapters: {
      'ollama-local': async request => ({ provider: 'local', request }),
      'approved-cloud': async request => ({ provider: 'online', request }),
      ...adapters
    },
    audit: async event => { events.push(event); },
    now: () => NOW
  });
  return { policy, events };
}

test('local loopback provider works in local-only mode', async () => {
  const { policy, events } = setup();
  const result = await policy.dispatch({
    mode: 'local-only', action: 'inference', purpose: 'offline-chat',
    dataClasses: ['user-prompt'], provider: local, payload
  });
  assert.equal(result.provider, 'local');
  assert.equal(events.length, 1);
  assert.equal(events[0].decision, 'allow');
  assert.equal(events[0].destinationHost, '127.0.0.1');
});

test('online provider is denied in local-only mode', async () => {
  let called = false;
  const { policy, events } = setup({ 'approved-cloud': async () => { called = true; } });
  await assert.rejects(policy.dispatch({
    mode: 'local-only', purpose: 'user-requested-answer',
    dataClasses: ['user-prompt'], provider: online, consent, payload
  }), error => error.code === 'online-disabled');
  assert.equal(called, false);
  assert.equal(events.at(-1).decision, 'deny');
});

test('online provider requires exact explicit consent in hybrid mode', async () => {
  const { policy } = setup();
  await assert.rejects(policy.dispatch({
    mode: 'hybrid', purpose: 'user-requested-answer',
    dataClasses: ['user-prompt'], provider: online, payload
  }), error => error.code === 'consent-not-granted');
});

test('online provider is allowed only for a matching unexpired grant', async () => {
  const { policy, events } = setup();
  const result = await policy.dispatch({
    mode: 'hybrid', purpose: 'user-requested-answer',
    dataClasses: ['user-prompt'], provider: online, consent, payload
  });
  assert.equal(result.provider, 'online');
  assert.equal(events[0].decision, 'allow');
  assert.equal(events[0].providerId, 'approved-cloud');
});

test('consent cannot be broadened to ungranted data classes or another purpose', async () => {
  const { policy } = setup();
  await assert.rejects(policy.dispatch({
    mode: 'hybrid', purpose: 'user-requested-answer',
    dataClasses: ['user-prompt', 'private-files'], provider: online, consent, payload
  }), error => error.code === 'consent-not-granted');
  await assert.rejects(policy.dispatch({
    mode: 'hybrid', purpose: 'background-training',
    dataClasses: ['user-prompt'], provider: online, consent, payload
  }), error => error.code === 'consent-not-granted');
});

test('expired, revoked, and wildcard grants are denied', async () => {
  const { policy } = setup();
  for (const bad of [
    { ...consent, expiresAt: '2026-12-11T17:59:59.000Z' },
    { ...consent, status: 'revoked' },
    { ...consent, dataClasses: ['*'] }
  ]) {
    await assert.rejects(policy.dispatch({
      mode: 'hybrid', purpose: 'user-requested-answer',
      dataClasses: ['user-prompt'], provider: online, consent: bad, payload
    }), error => error.code === 'consent-not-granted');
  }
});

test('online endpoints require exact HTTPS host allowlisting and standard port', async () => {
  const { policy } = setup();
  for (const endpoint of [
    'http://api.example-ai.com/v1',
    'https://evil.example/v1',
    'https://api.example-ai.com:8443/v1',
    'https://user:pass@api.example-ai.com/v1',
    'https://api.example-ai.com/v1?token=secret'
  ]) {
    await assert.rejects(policy.dispatch({
      mode: 'hybrid', purpose: 'user-requested-answer',
      dataClasses: ['user-prompt'], provider: { ...online, endpoint }, consent, payload
    }));
  }
});

test('local providers must bind to loopback', async () => {
  const { policy } = setup();
  await assert.rejects(policy.dispatch({
    mode: 'local-only', purpose: 'offline-chat',
    dataClasses: ['user-prompt'], provider: { ...local, endpoint: 'http://192.168.1.10:11434' }, payload
  }), error => error.code === 'local-endpoint-not-loopback');
});

test('audit failure fails closed before the provider adapter runs', async () => {
  let called = false;
  const policy = new HybridBridgePolicy({
    onlineHostAllowlist: [],
    adapters: { 'ollama-local': async () => { called = true; } },
    audit: async () => { throw new Error('disk full'); },
    now: () => NOW
  });
  await assert.rejects(policy.dispatch({
    mode: 'local-only', purpose: 'offline-chat',
    dataClasses: ['user-prompt'], provider: local, payload
  }), error => error.code === 'audit-unavailable');
  assert.equal(called, false);
});

test('audit metadata never includes prompt contents or credential values', async () => {
  const { policy, events } = setup();
  await policy.dispatch({
    mode: 'hybrid', purpose: 'user-requested-answer',
    dataClasses: ['user-prompt'], provider: online, consent,
    payload: { messages: [{ role: 'user', content: 'PRIVATE_SENTINEL' }] }
  });
  const serialized = JSON.stringify(events);
  assert.equal(serialized.includes('PRIVATE_SENTINEL'), false);
  assert.equal(serialized.includes('EXAMPLE_AI_KEY'), false);
});

test('adapter failures do not trigger hidden fallback', async () => {
  let localCalled = false;
  const { policy } = setup({
    'approved-cloud': async () => { throw new Error('provider down'); },
    'ollama-local': async () => { localCalled = true; return 'fallback'; }
  });
  await assert.rejects(policy.dispatch({
    mode: 'hybrid', purpose: 'user-requested-answer',
    dataClasses: ['user-prompt'], provider: online, consent, payload
  }), error => error.code === 'dispatch-failed');
  assert.equal(localCalled, false);
});

test('payload shape and registered adapter are required', async () => {
  const { policy } = setup();
  await assert.rejects(policy.dispatch({
    mode: 'local-only', purpose: 'offline-chat',
    dataClasses: ['user-prompt'], provider: local, payload: { text: 'hello' }
  }), error => error.code === 'invalid-payload');
  await assert.rejects(policy.dispatch({
    mode: 'local-only', purpose: 'offline-chat',
    dataClasses: ['user-prompt'], provider: { ...local, id: 'missing-adapter' }, payload
  }), error => error.code === 'adapter-unavailable');
});


test('adapter execution failures are recorded as errors, not policy denials', async () => {
  const { policy, events } = setup({
    'approved-cloud': async () => { throw new Error('provider down'); }
  });
  await assert.rejects(policy.dispatch({
    mode: 'hybrid', purpose: 'user-requested-answer',
    dataClasses: ['user-prompt'], provider: online, consent, payload
  }), error => error.code === 'dispatch-failed');
  assert.equal(events.at(-1).decision, 'error');
});
