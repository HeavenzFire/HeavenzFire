'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHomeBridge, isLocalAddress, validateBaseUrl, normalizeAllowlist } = require('./home-bridge.cjs');
const TOKEN = 'test-token-that-is-long-enough-for-validation';
const DEVICE = { entityId: 'light.office', read: true, readAttributes: ['brightness'], operations: [
  { service: 'turn_on', fields: { brightness: { type: 'integer', min: 1, max: 255 }, transition: { type: 'number', min: 0, max: 30 } } },
  { service: 'turn_off', fields: {} }
] };

async function fixture(options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-home-bridge-')); const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const payload = init.method === 'GET'
      ? { entity_id: 'light.office', state: 'on', last_changed: '2026-12-13T12:00:00Z', attributes: { brightness: 144, hidden_attribute: 'must-not-leak' } }
      : [{ entity_id: 'light.office', state: 'on' }];
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const bridge = await createHomeBridge({ baseUrl: 'http://127.0.0.1:8123', token: TOKEN, allowlist: [DEVICE],
    auditPath: path.join(dir, 'audit.jsonl'), fetchImpl, confirmActuation: options.confirmActuation || (async () => true),
    now: options.now || Date.now, approvalTtlMs: options.approvalTtlMs });
  return { bridge, calls, dir };
}

test('local network policy rejects public, DNS, and non-HTTP destinations', () => {
  for (const host of ['127.0.0.1', '192.168.1.20', '10.0.0.5', '172.20.0.4', '::1', 'fd00::10']) assert.equal(isLocalAddress(host), true);
  for (const host of ['8.8.8.8', '169.254.169.254', 'fe80::1', 'home-assistant.example.com', 'localhost']) assert.equal(isLocalAddress(host), false);
  assert.throws(() => validateBaseUrl('https://8.8.8.8'), /private\/loopback/);
  assert.throws(() => validateBaseUrl('https://169.254.169.254'), /private\/loopback/);
  assert.throws(() => validateBaseUrl('http://ha.example.com:8123'), /private\/loopback/);
  assert.throws(() => validateBaseUrl('http://localhost:8123'), /private\/loopback/);
  assert.throws(() => validateBaseUrl('ftp://127.0.0.1'), /HTTP\(S\)/);
  assert.throws(() => validateBaseUrl('http://192.168.1.20:8123'), /private\/loopback/);
  assert.equal(validateBaseUrl('https://192.168.1.20:8123'), 'https://192.168.1.20:8123');
  assert.equal(validateBaseUrl('http://[::1]:8123'), 'http://[::1]:8123');
});
test('allowlist rejects duplicate entities and services outside safety catalogue', () => {
  assert.throws(() => normalizeAllowlist([DEVICE, DEVICE]), /duplicate entityId/);
  assert.throws(() => normalizeAllowlist([{ entityId: 'light.office', operations: [{ service: 'call_service', fields: {} }] }]), /built-in safety catalogue/);
});
test('read path only exposes explicitly allowed attributes', async t => {
  const f = await fixture(); t.after(() => f.bridge.close());
  const state = await f.bridge.readState('light.office');
  assert.equal(state.state, 'on'); assert.deepEqual(state.attributes, { brightness: 144 });
  assert.equal(JSON.stringify(state).includes('must-not-leak'), false); assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].init.method, 'GET'); assert.equal(f.calls[0].init.headers.authorization, 'Bearer ' + TOKEN);
});
test('unlisted devices cannot be read', async t => {
  const f = await fixture(); t.after(() => f.bridge.close());
  await assert.rejects(f.bridge.readState('switch.unknown'), /device_not_allowlisted/); assert.equal(f.calls.length, 0);
});
test('actuation request stages approval and performs no HTTP call', async t => {
  const f = await fixture(); t.after(() => f.bridge.close());
  const a = await f.bridge.requestActuation({ entityId: 'light.office', service: 'turn_on', serviceData: { brightness: 144 }, requestId: 'agent59-request-001' });
  assert.equal(a.requiresHumanConfirmation, true); assert.equal(f.calls.length, 0); assert.equal(a.summary.serviceData.brightness, 144);
});
test('declined confirmation is audited and never actuates', async t => {
  const f = await fixture({ confirmActuation: async () => false }); t.after(() => f.bridge.close());
  const a = await f.bridge.requestActuation({ entityId: 'light.office', service: 'turn_on', requestId: 'agent59-request-002' });
  assert.deepEqual(await f.bridge.confirmAndExecute(a.approvalId), { executed: false, reason: 'human_declined' });
  assert.equal(f.calls.length, 0); await assert.rejects(f.bridge.confirmAndExecute(a.approvalId), /already_consumed/);
});
test('approved operation invokes only allowlisted Home Assistant service', async t => {
  const f = await fixture(); t.after(() => f.bridge.close());
  const a = await f.bridge.requestActuation({ entityId: 'light.office', service: 'turn_on',
    serviceData: { brightness: 144, transition: 1.5 }, requestId: 'agent59-request-003' });
  assert.equal(f.calls.length, 0); const result = await f.bridge.confirmAndExecute(a.approvalId);
  assert.equal(result.executed, true); assert.equal(f.calls.length, 1);
  assert.match(f.calls[0].url, /\/api\/services\/light\/turn_on$/);
  assert.deepEqual(JSON.parse(f.calls[0].init.body), { entity_id: 'light.office', brightness: 144, transition: 1.5 });
  assert.equal(f.calls[0].init.redirect, 'error');
});
test('service data rejects entity injection and out-of-range values', async t => {
  const f = await fixture(); t.after(() => f.bridge.close());
  await assert.rejects(f.bridge.requestActuation({ entityId: 'light.office', service: 'turn_on', serviceData: { entity_id: 'switch.other' } }), /not allowlisted/);
  await assert.rejects(f.bridge.requestActuation({ entityId: 'light.office', service: 'turn_on', serviceData: { brightness: 999 } }), /outside allowed range/);
  await assert.rejects(f.bridge.requestActuation({ entityId: 'light.office', service: 'turn_on', serviceData: { brightness: '255' } }), /invalid value/);
  await assert.rejects(f.bridge.requestActuation({ entityId: 'light.office', service: 'turn_on', serviceData: null }), /plain object/);
  assert.equal(f.calls.length, 0);
});
test('request IDs cannot be replayed', async t => {
  const f = await fixture(); t.after(() => f.bridge.close());
  const input = { entityId: 'light.office', service: 'turn_off', requestId: 'agent59-replay-01' };
  await f.bridge.requestActuation(input); await assert.rejects(f.bridge.requestActuation(input), /replay_detected/);
});
test('expired approval is consumed without execution', async t => {
  let now = 100000; const f = await fixture({ now: () => now, approvalTtlMs: 1000 }); t.after(() => f.bridge.close());
  const a = await f.bridge.requestActuation({ entityId: 'light.office', service: 'turn_off', requestId: 'agent59-expire-01' });
  now += 1001; await assert.rejects(f.bridge.confirmAndExecute(a.approvalId), /approval_expired/); assert.equal(f.calls.length, 0);
});
test('missing confirmation callback fails closed', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-home-bridge-'));
  const bridge = await createHomeBridge({ baseUrl: 'http://127.0.0.1:8123', token: TOKEN, allowlist: [DEVICE],
    auditPath: path.join(dir, 'audit.jsonl'), fetchImpl: async () => { throw new Error('must_not_run'); } });
  t.after(() => bridge.close());
  const a = await bridge.requestActuation({ entityId: 'light.office', service: 'turn_off', requestId: 'agent59-no-confirm' });
  await assert.rejects(bridge.confirmAndExecute(a.approvalId), /confirmation_unavailable/);
});
test('audit hash chain detects tampering', async t => {
  const f = await fixture(); t.after(() => f.bridge.close()); await f.bridge.readState('light.office');
  assert.equal((await f.bridge.verifyAudit()).ok, true);
  const p = path.join(f.dir, 'audit.jsonl'); const original = await fs.readFile(p, 'utf8');
  await fs.writeFile(p, original.replace('"outcome":"success"', '"outcome":"tampered"'));
  assert.equal((await f.bridge.verifyAudit()).ok, false);
});
test('startup refuses truncated audit log', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-home-bridge-')); const auditPath = path.join(dir, 'audit.jsonl');
  await fs.writeFile(auditPath, '{"seq":1');
  await assert.rejects(createHomeBridge({ baseUrl: 'http://127.0.0.1:8123', token: TOKEN, allowlist: [DEVICE],
    auditPath, fetchImpl: async () => new Response('{}') }), /audit_log_truncated/);
});
test('audit never contains bearer token', async t => {
  const f = await fixture(); t.after(() => f.bridge.close()); await f.bridge.readState('light.office');
  const auditText = await fs.readFile(path.join(f.dir, 'audit.jsonl'), 'utf8'); assert.equal(auditText.includes(TOKEN), false);
});



test('request IDs remain consumed across bridge restarts', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-home-bridge-'));
  const auditPath = path.join(dir, 'audit.jsonl');
  const options = { baseUrl: 'http://127.0.0.1:8123', token: TOKEN, allowlist: [DEVICE], auditPath,
    fetchImpl: async () => new Response('{}'), confirmActuation: async () => true };
  const first = await createHomeBridge(options);
  await first.requestActuation({ entityId: 'light.office', service: 'turn_off', requestId: 'agent59-persist-01' });
  await first.close();
  const second = await createHomeBridge(options);
  try {
    await assert.rejects(second.requestActuation({ entityId: 'light.office', service: 'turn_off', requestId: 'agent59-persist-01' }), /replay_detected/);
  } finally { await second.close(); }
});

test('concurrent duplicate request IDs admit only one approval', async t => {
  const f = await fixture(); t.after(() => f.bridge.close());
  const input = { entityId: 'light.office', service: 'turn_off', requestId: 'agent59-concurrent-01' };
  const results = await Promise.allSettled([f.bridge.requestActuation(input), f.bridge.requestActuation(input)]);
  assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(results.filter(x => x.status === 'rejected').length, 1);
});

test('null service data is rejected rather than treated as an empty payload', async t => {
  const f = await fixture(); t.after(() => f.bridge.close());
  await assert.rejects(f.bridge.requestActuation({
    entityId: 'light.office', service: 'turn_on', serviceData: null, requestId: 'agent59-null-001'
  }), /plain object/);
});

test('rejected capability requests are recorded without exposing arbitrary input', async t => {
  const f = await fixture(); t.after(() => f.bridge.close());
  await assert.rejects(f.bridge.requestActuation({
    entityId: 'switch.not-registered', service: 'turn_on', requestId: 'agent59-reject-001'
  }), /device_not_allowlisted/);
  const auditPath = path.join(f.dir, 'audit.jsonl');
  const rows = (await fs.readFile(auditPath, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(rows[0].type, 'actuation.rejected');
  assert.equal(rows[0].details.reason, 'device_not_allowlisted');
  assert.equal(rows[0].details.entityId, null);
});

test('approval expiring while the confirmation UI is open never actuates', async t => {
  let now = 50000;
  const f = await fixture({ now: () => now, approvalTtlMs: 1000,
    confirmActuation: async () => { now += 1001; return true; } });
  t.after(() => f.bridge.close());
  const a = await f.bridge.requestActuation({
    entityId: 'light.office', service: 'turn_off', requestId: 'agent59-expire-ui-001'
  });
  await assert.rejects(f.bridge.confirmAndExecute(a.approvalId), /approval_expired/);
  assert.equal(f.calls.length, 0);
});

test('pending approval capacity is enforced under concurrent requests', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-home-bridge-'));
  const bridge = await createHomeBridge({
    baseUrl: 'http://127.0.0.1:8123', token: TOKEN, allowlist: [DEVICE],
    auditPath: path.join(dir, 'audit.jsonl'), maxPending: 1,
    fetchImpl: async () => new Response('{}'), confirmActuation: async () => true
  });
  t.after(() => bridge.close());
  const results = await Promise.allSettled([
    bridge.requestActuation({ entityId: 'light.office', service: 'turn_off', requestId: 'agent59-capacity-01' }),
    bridge.requestActuation({ entityId: 'light.office', service: 'turn_off', requestId: 'agent59-capacity-02' })
  ]);
  assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(results.filter(x => x.status === 'rejected').length, 1);
});
