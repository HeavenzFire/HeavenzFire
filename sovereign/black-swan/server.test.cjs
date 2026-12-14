'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createServer, authorizeEgress, assertLoopbackBind, Ledger } = require('./server.cjs');

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + server.address().port;
}
async function close(server) { if (server.listening) await new Promise(resolve => server.close(resolve)); }
async function fixture(t, options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'black-swan-'));
  const app = createServer({ port: 0, dataDir: dir, ...options });
  const address = await app.start();
  t.after(async () => { await app.close(); await fs.rm(dir, { recursive: true, force: true }); });
  return { app, base: 'http://127.0.0.1:' + address.port, dir };
}
async function json(url, options) { const r = await fetch(url, options); return { status: r.status, body: await r.json() }; }

test('egress policy allows loopback and denies all unlisted remote destinations', () => {
  assert.deepEqual(authorizeEgress('http://127.0.0.1:11434/api/tags'), { allowed: true, scope: 'loopback' });
  assert.equal(authorizeEgress('http://example.com').allowed, false);
  assert.equal(authorizeEgress('https://example.com').allowed, false);
  assert.equal(authorizeEgress('https://example.com', new Set(['https://example.com'])).allowed, true);
  assert.equal(authorizeEgress('https://user:pass@example.com', new Set(['https://example.com'])).allowed, false);
});
test('control plane refuses non-loopback binds', () => {
  assert.throws(() => assertLoopbackBind('0.0.0.0'), /loopback only/);
  assert.throws(() => createServer({ host: '192.168.1.20' }), /loopback only/);
});
test('health and Sophia handshake expose only bounded local capabilities', async t => {
  const { base } = await fixture(t);
  const health = await json(base + '/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.egress, 'default-deny');
  const handshake = await json(base + '/api/v1/extension/handshake');
  assert.equal(handshake.body.protocol, 'heavenzfire.sophia-bridge.v1');
  assert.equal(handshake.body.capabilities.includes('chat.local'), true);
  assert.equal(handshake.body.capabilities.includes('filesystem.write'), false);
});
test('unrecognized browser origins are denied', async t => {
  const { base } = await fixture(t);
  const r = await json(base + '/health', { headers: { origin: 'https://attacker.invalid' } });
  assert.equal(r.status, 403);
});
test('pinned HeavenzFire extension origin receives CORS only when explicitly configured', async t => {
  const extensionId = 'kdibjialfkpgkikfipippbapjllenfik';
  const { base } = await fixture(t, { extensionId });
  const response = await fetch(base + '/api/v1/extension/handshake', { headers: { origin: 'chrome-extension://' + extensionId } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), 'chrome-extension://' + extensionId);
});
test('identity is generated locally and remains stable across reads', async t => {
  const { base } = await fixture(t);
  const a = await json(base + '/api/v1/identity'), b = await json(base + '/api/v1/identity');
  assert.equal(a.body.id, b.body.id);
  assert.match(a.body.publicKeyFingerprint, /^[a-f0-9]{64}$/);
  assert.match(a.body.publicKey, /BEGIN PUBLIC KEY/);
});
test('memory export is signed and accepted; modified bundle is rejected', async t => {
  const { base } = await fixture(t);
  const exported = await json(base + '/api/v1/memory/export');
  assert.equal(exported.status, 200);
  const imported = await json(base + '/api/v1/memory/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ envelope: { ...exported.body, publicKey: exported.body.publicKey } }) });
  assert.equal(imported.status, 200);
  const changed = structuredClone(exported.body);
  changed.bundle.memory.entries.push({ text: 'tampered' });
  const rejected = await json(base + '/api/v1/memory/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ envelope: changed }) });
  assert.equal(rejected.status, 400);
  assert.equal(rejected.body.error, 'signature_invalid');
});
test('local Ollama inventory and inference are used without cloud fallback', async t => {
  let chatCalls = 0;
  const ollama = http.createServer((req, res) => {
    if (req.url === '/api/tags') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ models: [{ name: 'qwen2.5:3b' }] })); }
    if (req.url === '/api/chat') { chatCalls++; req.resume(); res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ message: { content: 'local-ok' } })); }
    res.writeHead(404); res.end('{}');
  });
  const ollamaUrl = await listen(ollama);
  t.after(() => close(ollama));
  const { base } = await fixture(t, { ollama: ollamaUrl });
  const runtime = await json(base + '/api/v1/runtime');
  assert.deepEqual(runtime.body.models, ['qwen2.5:3b']);
  const response = await json(base + '/api/v1/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'qwen2.5:3b', prompt: 'test' }) });
  assert.equal(response.status, 200);
  assert.equal(response.body.provider, 'ollama-local');
  assert.equal(response.body.response, 'local-ok');
  assert.equal(chatCalls, 1);
  const absent = await json(base + '/api/v1/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'not-installed', prompt: 'test' }) });
  assert.equal(absent.status, 400);
  assert.equal(chatCalls, 1);
});
test('poller checks three configured local services', async t => {
  const { base } = await fixture(t);
  const result = await json(base + '/api/v1/poll/run', { method: 'POST' });
  assert.equal(result.status, 200);
  assert.equal(result.body.egress, 'default-deny');
  assert.deepEqual(Object.keys(result.body.services).sort(), ['ollama', 'orchestrator', 'peerlink']);
});
test('PeerLink local health is included in the runtime poll', async t => {
  const peerlink = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); });
  const peerlinkUrl = await listen(peerlink);
  t.after(() => close(peerlink));
  const { base } = await fixture(t, { peerlink: peerlinkUrl });
  const result = await json(base + '/api/v1/runtime');
  assert.equal(result.body.peerlink.reachable, true);
});
test('PeerLink remote health is denied unless exact HTTPS origin is allowlisted', async t => {
  const { base } = await fixture(t, { peerlink: 'https://peer.example/health' });
  const denied = await json(base + '/api/v1/peerlink/health');
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error, 'peerlink_egress_denied');
});
test('ledger detects altered records and hash-chain breaks', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'black-swan-ledger-'));
  const file = path.join(dir, 'events.jsonl'), ledger = new Ledger(file);
  await ledger.init(); await ledger.append('test.event', { value: 1 }); await ledger.append('test.event', { value: 2 });
  assert.equal((await ledger.verify()).valid, true);
  const rows = await ledger.entries(); rows[0].type = 'altered';
  await fs.writeFile(file, rows.map(JSON.stringify).join('\n') + '\n');
  const result = await ledger.verify();
  assert.equal(result.valid, false);
  assert.equal(result.failedAt, 1);
  await fs.rm(dir, { recursive: true, force: true });
});
test('ledger serializes concurrent appends without duplicate sequence numbers', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'black-swan-ledger-concurrent-'));
  const ledger = new Ledger(path.join(dir, 'events.jsonl'));
  await ledger.init();
  await Promise.all(Array.from({ length: 16 }, (_, i) => ledger.append('concurrent.event', { index: i })));
  const rows = await ledger.entries();
  assert.equal(rows.length, 16);
  assert.deepEqual(rows.map(row => row.sequence), Array.from({ length: 16 }, (_, i) => i + 1));
  assert.equal((await ledger.verify()).valid, true);
  await fs.rm(dir, { recursive: true, force: true });
});
test('unknown API routes fail closed', async t => {
  const { base } = await fixture(t);
  const r = await json(base + '/api/v1/arbitrary-external-fetch');
  assert.equal(r.status, 404);
});