'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ENTRY = path.join(__dirname, 'server.cjs');

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', error => error ? reject(error) : resolve()));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

test('local browser session navigates, interacts, snapshots, screenshots, and closes', { timeout: 60000 }, async t => {
  const fixture = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><title>HeavenzFire Fixture</title></head><body><label>Query <input id="query"></label><button id="go" onclick="document.querySelector(\'#result\').textContent = document.querySelector(\'#query\').value">Run</button><p id="result">Ready</p></body></html>');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const fixturePort = fixture.address().port;
  const servicePort = await freePort();
  const origin = 'http://127.0.0.1:' + fixturePort;
  const child = spawn(process.execPath, [ENTRY], {
    env: { ...process.env, HF_BROWSER_MODE: 'local', HF_BROWSER_HOST: '127.0.0.1', HF_BROWSER_PORT: String(servicePort), HF_BROWSER_TOKEN: '' },
    stdio: 'ignore'
  });
  const base = 'http://127.0.0.1:' + servicePort;
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(base + '/health');
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  if (!ready) {
    child.kill();
    await new Promise(resolve => fixture.close(resolve));
    throw new Error('Browser Platform did not start. Ensure Playwright Chromium is installed.');
  }
  t.after(async () => {
    child.kill();
    await new Promise(resolve => fixture.close(resolve));
  });

  const rejectedOrigin = await fetch(base + '/v1/sessions', {
    method: 'POST',
    headers: { origin: 'https://attacker.example', 'content-type': 'application/json' },
    body: '{}'
  });
  assert.equal(rejectedOrigin.status, 403);
  assert.equal((await rejectedOrigin.json()).error, 'origin_not_allowed');

  const rejectedContentType = await fetch(base + '/v1/sessions', {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: '{}'
  });
  assert.equal(rejectedContentType.status, 415);
  assert.equal((await rejectedContentType.json()).error, 'application_json_required');

  const rejectedHost = await new Promise((resolve, reject) => {
    const req = http.request(base + '/health', { headers: { host: 'attacker.example' } }, response => {
      response.resume();
      resolve(response);
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal(rejectedHost.statusCode, 403);

  const created = await fetch(base + '/v1/sessions', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ allowedOrigins: [origin], startUrl: origin })
  });
  assert.equal(created.status, 201);
  const { session } = await created.json();

  let lastActionAt = 0;
  const action = async body => {
    const remaining = 1500 - (Date.now() - lastActionAt);
    if (lastActionAt && remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
    const response = await fetch(base + '/v1/sessions/' + session.id + '/actions', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
    });
    const data = await response.json();
    lastActionAt = Date.now();
    if (!response.ok) throw new Error(data.error);
    return data.result;
  };

  const initial = await action({ type: 'snapshot' });
  assert.equal(initial.title, 'HeavenzFire Fixture');
  assert.match(initial.text, /Ready/);

  await action({ type: 'fill', selector: '#query', value: 'browser works' });
  await action({ type: 'click', selector: '#go' });
  const updated = await action({ type: 'snapshot' });
  assert.match(updated.text, /browser works/);

  const screenshot = await action({ type: 'screenshot' });
  assert.equal(screenshot.mimeType, 'image/jpeg');
  assert.ok(Buffer.from(screenshot.base64, 'base64').length > 100);

  const deniedRemaining = 1500 - (Date.now() - lastActionAt);
  if (deniedRemaining > 0) await new Promise(resolve => setTimeout(resolve, deniedRemaining));
  const denied = await fetch(base + '/v1/sessions/' + session.id + '/actions', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'navigate', url: 'https://example.org/' })
  });
  assert.equal(denied.status, 403);
  assert.match((await denied.json()).error, /allowlist/);

  const closed = await fetch(base + '/v1/sessions/' + session.id, { method: 'DELETE' });
  assert.equal(closed.status, 200);
});


test('Streamable HTTP MCP transport runs real browser tools end to end', { timeout: 60000 }, async t => {
  const fixture = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><title>HeavenzFire MCP Fixture</title></head><body><label>Query <input id="query"></label><button id="go" onclick="document.querySelector(\'#result\').textContent = document.querySelector(\'#query\').value">Run</button><p id="result">Ready</p></body></html>');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const fixturePort = fixture.address().port;
  const servicePort = await freePort();
  const origin = 'http://127.0.0.1:' + fixturePort;
  const child = spawn(process.execPath, [ENTRY], {
    env: { ...process.env, HF_BROWSER_MODE: 'local', HF_BROWSER_HOST: '127.0.0.1', HF_BROWSER_PORT: String(servicePort), HF_BROWSER_TOKEN: '' },
    stdio: 'ignore'
  });
  const base = 'http://127.0.0.1:' + servicePort;
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(base + '/health');
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  if (!ready) {
    child.kill();
    await new Promise(resolve => fixture.close(resolve));
    throw new Error('Browser Platform did not start for MCP integration test.');
  }
  t.after(async () => {
    child.kill();
    await new Promise(resolve => fixture.close(resolve));
  });

  let requestId = 0;
  const rpc = async (method, params = {}) => {
    const response = await fetch(base + '/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-03-26' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++requestId, method, params })
    });
    assert.equal(response.status, 200);
    return response.json();
  };

  const initialized = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'integration-test', version: '1.0.0' } });
  assert.equal(initialized.result.protocolVersion, '2025-03-26');
  const discovered = await rpc('tools/list');
  assert.equal(discovered.result.tools.length, 13);

  const lastActionBySession = new Map();
  const actionToolNames = new Set([
    'browser_navigate', 'browser_click', 'browser_fill', 'browser_press',
    'browser_scroll', 'browser_back', 'browser_forward', 'browser_reload',
    'browser_snapshot', 'browser_screenshot'
  ]);
  const invoke = async (name, args = {}) => {
    const sessionId = args.sessionId;
    if (sessionId && actionToolNames.has(name)) {
      const last = lastActionBySession.get(sessionId) || 0;
      const remaining = 1500 - (Date.now() - last);
      if (last && remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
    }
    const response = await rpc('tools/call', { name, arguments: args });
    if (sessionId && actionToolNames.has(name)) lastActionBySession.set(sessionId, Date.now());
    assert.equal(response.error, undefined);
    assert.notEqual(response.result.isError, true, response.result.content?.[0]?.text);
    return response.result;
  };
  const created = await invoke('browser_create_session', { allowedOrigins: [origin], startUrl: origin });
  const session = JSON.parse(created.content[0].text).session;
  assert.ok(session.id);

  const snapshot = await invoke('browser_snapshot', { sessionId: session.id });
  assert.equal(JSON.parse(snapshot.content[0].text).title, 'HeavenzFire MCP Fixture');

  await invoke('browser_fill', { sessionId: session.id, selector: '#query', value: 'MCP works' });
  await invoke('browser_click', { sessionId: session.id, selector: '#go' });
  const updated = await invoke('browser_snapshot', { sessionId: session.id });
  assert.match(JSON.parse(updated.content[0].text).text, /MCP works/);

  const screenshot = await invoke('browser_screenshot', { sessionId: session.id });
  assert.equal(screenshot.content[0].type, 'image');
  assert.equal(screenshot.content[0].mimeType, 'image/jpeg');
  assert.ok(Buffer.from(screenshot.content[0].data, 'base64').length > 100);

  const blockedRemaining = 1500 - (Date.now() - (lastActionBySession.get(session.id) || 0));
  if (lastActionBySession.has(session.id) && blockedRemaining > 0) await new Promise(resolve => setTimeout(resolve, blockedRemaining));
  const blocked = await rpc('tools/call', { name: 'browser_navigate', arguments: { sessionId: session.id, url: 'https://example.org/' } });
  assert.equal(blocked.result.isError, true);
  assert.match(blocked.result.content[0].text, /allowlist/);

  const closed = await invoke('browser_close_session', { sessionId: session.id });
  assert.equal(JSON.parse(closed.content[0].text).closed, true);
});
