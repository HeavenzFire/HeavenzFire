'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createConsoleOrchestrator } = require('./console-orchestrator.js');

const TOKEN = 'dots-console-test-' + 'x'.repeat(40);
function fixture(options = {}) {
  const now = options.now || Date.now();
  const task = options.task || {
    id: '11111111-1111-4111-8111-111111111111',
    type: 'browser_console',
    status: 'leased',
    approved: true,
    approval: { signature: 'owner-signature-marker', expiresAt: now + 60000 },
    workerId: 'hf-browser-console',
    leaseGeneration: 1,
    maxRetries: 0,
    input: { consoleAccess: {
      schema: 'heavenzfire.browser.console-access.v1',
      capability: 'console.read',
      operations: ['console.read'],
      tabId: 5,
      origin: 'https://example.test',
      issuedAt: now,
      expiresAt: now + 30000,
      durationMs: 30000,
      maxEvents: 2
    } }
  };
  const session = Object.assign({ dotsApiToken: TOKEN, consoleAccessEnabled: true }, options.session || {});
  const calls = [];
  const debuggerEvents = [];
  const detached = [];
  const attached = [];
  let heartbeatFails = false;
  const chrome = {
    storage: {
      session: {
        get: async keys => {
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, session[k]]));
          return { [keys]: session[keys] };
        },
        set: async values => Object.assign(session, values),
        remove: async key => { for (const k of (Array.isArray(key) ? key : [key])) delete session[k]; }
      }
    },
    tabs: { get: async id => ({ id, url: options.tabUrl || 'https://example.test/path' }) },
    debugger: {
      onEvent: { addListener: fn => debuggerEvents.push(fn) },
      onDetach: { addListener: fn => { chrome._onDetach = fn; } },
      attach: async target => { attached.push(target.tabId); },
      sendCommand: async () => ({}),
      detach: async target => { detached.push(target.tabId); }
    },
    alarms: { create: () => {} }
  };
  const fetch = async (url, request) => {
    const route = new URL(url).pathname;
    const body = JSON.parse(request.body || '{}');
    calls.push({ route, body, headers: request.headers });
    if (route === '/v1/leases/claim') return { ok: true, status: 200, json: async () => ({ ok: true, task: options.noTask ? null : task }) };
    if (route === '/v1/leases/heartbeat') {
      if (heartbeatFails) return { ok: false, status: 409, json: async () => ({ ok: false, error: 'lease_not_owned' }) };
      return { ok: true, status: 200, json: async () => ({ ok: true, task: { ...task, status: 'leased', workerId: 'hf-browser-console', leaseGeneration: 1, leaseUntil: now + 120000 } }) };
    }
    if (route.endsWith('/complete')) return { ok: true, status: 200, json: async () => ({ ok: true, task: { ...task, status: 'completed', result: body.result } }) };
    if (route.endsWith('/fail')) return { ok: true, status: 200, json: async () => ({ ok: true }) };
    if (route === '/v1/leases/release') return { ok: true, status: 200, json: async () => ({ ok: true }) };
    return { ok: false, status: 404, json: async () => ({ ok: false, error: 'not_found' }) };
  };
  const orchestrator = createConsoleOrchestrator({ chrome, fetch, now: () => now });
  return { orchestrator, chrome, session, task, calls, debuggerEvents, detached, attached, failHeartbeat: () => { heartbeatFails = true; } };
}
test('owner-approved exact-tab console lease captures bounded redacted console events', async () => {
  const f = fixture();
  await f.orchestrator.start();
  assert.deepEqual(f.attached, [5]);
  await f.orchestrator.handleEvent({ tabId: 5 }, 'Runtime.consoleAPICalled', { type: 'log', args: [{ type: 'string', value: 'hello world' }, { type: 'string', value: 'Bearer abcdef123456789' }] });
  await f.orchestrator.handleEvent({ tabId: 5 }, 'Runtime.consoleAPICalled', { type: 'warning', args: [{ type: 'string', value: 'password=topsecret' }] });
  const state = await f.orchestrator.status();
  assert.equal(state.status, 'COMPLETED');
  assert.equal(state.eventCount, 2);
  const results = await f.orchestrator.results();
  assert.equal(results.events.length, 2);
  assert.match(results.events[0].text, /hello world/);
  assert.match(results.events[0].text, /REDACTED/);
  assert.doesNotMatch(results.events[1].text, /topsecret/);
  const complete = f.calls.find(c => c.route.endsWith('/complete'));
  assert.equal(complete.body.result.eventCount, 2);
  assert.equal(Object.hasOwn(complete.body.result, 'events'), false, 'raw console text must not enter the Dots journal');
  assert.deepEqual(f.detached, [5]);
});
test('missing owner signature and wrong tab origin fail closed without debugger access', async () => {
  const unsigned = fixture({ task: { ...fixture().task, approval: null } });
  await unsigned.orchestrator.start();
  assert.equal((await unsigned.orchestrator.status()).status, 'ABSTAIN');
  assert.equal(unsigned.attached.length, 0);
  assert.ok(unsigned.calls.some(c => c.route.endsWith('/fail')));
  const wrongOrigin = fixture({ tabUrl: 'https://different.test/' });
  await wrongOrigin.orchestrator.start();
  assert.equal((await wrongOrigin.orchestrator.status()).status, 'ABSTAIN');
  assert.equal(wrongOrigin.attached.length, 0);
  assert.ok(wrongOrigin.calls.some(c => c.route === '/v1/leases/release'));
});
test('owner revocation detaches debugger and terminally completes the Dots lease', async () => {
  const f = fixture();
  await f.orchestrator.start();
  await f.orchestrator.revoke('owner_revoked_console_access');
  assert.equal((await f.orchestrator.status()).status, 'REVOKED');
  assert.deepEqual(f.detached, [5]);
  const complete = f.calls.find(c => c.route.endsWith('/complete'));
  assert.equal(complete.body.result.status, 'revoked');
  assert.equal(f.session.consoleAccessEnabled, false);
});
test('heartbeat failure detaches and abstains rather than using a stale lease', async () => {
  const f = fixture();
  await f.orchestrator.start();
  f.failHeartbeat();
  await f.orchestrator.heartbeat();
  assert.equal((await f.orchestrator.status()).status, 'ABSTAIN');
  assert.deepEqual(f.detached, [5]);
  assert.equal(f.calls.some(c => c.route.endsWith('/complete')), false);
});
test('service-worker reconnect restores only after a successful fenced heartbeat', async () => {
  const f = fixture();
  f.session.hfConsoleLease = { task: f.task, spec: f.task.input.consoleAccess, events: [], startedAt: Date.now(), workerId: 'hf-browser-console' };
  await f.orchestrator.start();
  assert.deepEqual(f.attached, [5]);
  assert.ok(f.calls.some(c => c.route === '/v1/leases/heartbeat'));
  assert.equal((await f.orchestrator.status()).status, 'ACTIVE');
});
test('disabled or unpaired service worker does not claim console tasks', async () => {
  const f = fixture({ session: { consoleAccessEnabled: false } });
  await f.orchestrator.start();
  assert.equal(f.calls.some(c => c.route === '/v1/leases/claim'), false);
  assert.equal((await f.orchestrator.status()).status, 'DISABLED');
});
