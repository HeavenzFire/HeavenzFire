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

  const created = await fetch(base + '/v1/sessions', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ allowedOrigins: [origin], startUrl: origin })
  });
  assert.equal(created.status, 201);
  const { session } = await created.json();

  const action = async body => {
    const response = await fetch(base + '/v1/sessions/' + session.id + '/actions', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
    });
    const data = await response.json();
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

  const denied = await fetch(base + '/v1/sessions/' + session.id + '/actions', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'navigate', url: 'https://example.org/' })
  });
  assert.equal(denied.status, 403);
  assert.match((await denied.json()).error, /allowlist/);

  const closed = await fetch(base + '/v1/sessions/' + session.id, { method: 'DELETE' });
  assert.equal(closed.status, 200);
});
