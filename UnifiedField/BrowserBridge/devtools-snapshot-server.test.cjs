'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDevtoolsSnapshotServer, EXTENSION_ORIGIN } = require('./devtools-snapshot-server.cjs');

function requestText(port, method, route, body, origin) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port, method, path: route,
      headers: {
        ...(origin ? { Origin: origin } : {}),
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {})
      }
    }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: raw }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function request(port, method, route, body, origin) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port, method, path: route,
      headers: {
        ...(origin ? { Origin: origin } : {}),
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {})
      }
    }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: raw ? JSON.parse(raw) : null }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('snapshot bridge accepts the pinned extension origin and stores a verified local record', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-devtools-api-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const server = createDevtoolsSnapshotServer({
    port,
    snapshotPath: path.join(directory, 'latest.json'),
    eventsPath: path.join(directory, 'events.jsonl')
  });
  try {
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
    const payload = {
      schema: 'heavenzfire.devtools-snapshot.v1',
      page: { url: 'https://example.com/app?session=private', title: 'API fixture', readyState: 'complete' },
      resources: [{ url: 'https://example.com/app.js?key=private', type: 'script' }],
      requests: [{ method: 'GET', status: 200, url: 'https://example.com/api?token=private', type: 'application/json', durationMs: 5 }]
    };
    const posted = await request(port, 'POST', '/api/devtools/snapshot', payload, EXTENSION_ORIGIN);
    assert.equal(posted.status, 201);
    assert.equal(posted.body.ok, true);
    assert.match(posted.body.digest, /^[a-f0-9]{64}$/);
    assert.equal(posted.headers['access-control-allow-origin'], EXTENSION_ORIGIN);
    const read = await request(port, 'GET', '/api/devtools/snapshot');
    assert.equal(read.status, 200);
    assert.equal(read.body.snapshot.page.url, 'https://example.com/app?[query redacted]');
    assert.equal(read.body.snapshot.resources[0].url, 'https://example.com/app.js?[query redacted]');
    assert.equal(read.body.snapshot.requests[0].url, 'https://example.com/api?[query redacted]');
    assert.equal(read.body.snapshot.integrity.digest, posted.body.digest);
    const events = await request(port, 'GET', '/api/devtools/events');
    assert.equal(events.status, 200);
    assert.equal(events.body.events.length, 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('snapshot bridge rejects untrusted origins and requires the pinned extension for writes', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-devtools-origin-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const server = createDevtoolsSnapshotServer({
    port,
    snapshotPath: path.join(directory, 'latest.json'),
    eventsPath: path.join(directory, 'events.jsonl')
  });
  try {
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
    const bad = await request(port, 'POST', '/api/devtools/snapshot', {
      schema: 'heavenzfire.devtools-snapshot.v1'
    }, 'https://evil.example');
    assert.equal(bad.status, 403);
    const untrusted = await request(port, 'POST', '/api/devtools/snapshot', {
      schema: 'heavenzfire.devtools-snapshot.v1'
    }, 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    assert.equal(untrusted.status, 403);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('snapshot bridge answers extension CORS preflight only for the pinned origin', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-devtools-cors-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const server = createDevtoolsSnapshotServer({
    port,
    snapshotPath: path.join(directory, 'latest.json'),
    eventsPath: path.join(directory, 'events.jsonl')
  });
  try {
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
    const allowed = await request(port, 'OPTIONS', '/api/devtools/snapshot', undefined, EXTENSION_ORIGIN);
    assert.equal(allowed.status, 204);
    assert.equal(allowed.headers['access-control-allow-origin'], EXTENSION_ORIGIN);
    const denied = await request(port, 'OPTIONS', '/api/devtools/snapshot', undefined, 'https://evil.example');
    assert.equal(denied.status, 403);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('Browser Intelligence static shell is served with reserved layout and cache policy', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-intelligence-static-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const server = createDevtoolsSnapshotServer({
    port,
    snapshotPath: path.join(directory, 'latest.json'),
    eventsPath: path.join(directory, 'events.jsonl')
  });
  try {
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
    const health = await request(port, 'GET', '/health');
    assert.equal(health.body.inference_upstream, 'http://127.0.0.1:11820/v1/chat/completions');
    assert.equal(health.body.inference_model, 'heavenzfire-unified');
    const page = await requestText(port, 'GET', '/intelligence/');
    assert.equal(page.status, 200);
    assert.match(page.headers['content-type'], /text\/html/);
    assert.match(page.body, /Browser Intelligence/);
    const css = await requestText(port, 'GET', '/intelligence/styles.css');
    assert.equal(css.status, 200);
    assert.match(css.body, /aspect-ratio:16\/7/);
    const sw = await requestText(port, 'GET', '/intelligence/sw.js');
    assert.equal(sw.status, 200);
    assert.equal(sw.headers['cache-control'], 'no-cache');
    const unknown = await requestText(port, 'GET', '/intelligence/../../devtools-snapshot-server.cjs');
    assert.equal(unknown.status, 404);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('Browser Intelligence proxies bounded streaming inference only to a loopback upstream', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-intelligence-proxy-'));
  const upstreamPort = 30000 + Math.floor(Math.random() * 20000);
  const localPort = 20000 + Math.floor(Math.random() * 10000);
  let forwarded;
  const upstream = http.createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      forwarded = JSON.parse(raw);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write('data: {"choices":[{"delta":{"content":"local"}}]}\n\n');
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise(resolve => upstream.listen(upstreamPort, '127.0.0.1', resolve));
  const server = createDevtoolsSnapshotServer({
    port: localPort,
    inferenceUrl: 'http://127.0.0.1:' + upstreamPort + '/v1/chat/completions',
    snapshotPath: path.join(directory, 'latest.json'),
    eventsPath: path.join(directory, 'events.jsonl')
  });
  try {
    await new Promise(resolve => server.listen(localPort, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + localPort;
    const result = await requestText(localPort, 'POST', '/api/inf', {
      messages: [{ role: 'user', content: 'hello' }],
      temperature: 9,
      max_tokens: 99999
    }, origin);
    assert.equal(result.status, 200);
    assert.match(result.headers['content-type'], /text\/event-stream/);
    assert.match(result.body, /local/);
    assert.equal(forwarded.model, 'heavenzfire-unified');
    assert.equal(forwarded.stream, true);
    assert.equal(forwarded.temperature, 2);
    assert.equal(forwarded.max_tokens, 8192);
    const denied = await requestText(localPort, 'POST', '/api/inf', {
      messages: [{ role: 'user', content: 'hello' }]
    }, 'https://evil.example');
    assert.equal(denied.status, 403);
    const invalid = await requestText(localPort, 'POST', '/api/inf', {
      messages: [{ role: 'tool', content: 'not allowed' }]
    }, origin);
    assert.equal(invalid.status, 400);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => upstream.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('Browser Intelligence launchers support explicit single-provider degraded mode without model substitution', () => {
  const browserLauncher = fs.readFileSync(path.join(__dirname, 'Start-HeavenzFire-BrowserIntelligence.ps1'), 'utf8');
  const fabricLauncher = fs.readFileSync(path.join(__dirname, '..', 'InferenceFabric', 'Start-HeavenzFire-InferenceFabric.ps1'), 'utf8');
  assert.match(browserLauncher, /ValidateSet\('heavenzfire-unified','heavenzfire-fast'\)/);
  assert.match(browserLauncher, /-AllowDegraded/);
  assert.match(browserLauncher, /Selected model .* not present in the live Fabric model inventory/);
  assert.match(browserLauncher, /inference_model/);
  assert.match(fabricLauncher, /\[switch\]\$AllowDegraded/);
  assert.match(fabricLauncher, /\$minimumReady = if \(\$AllowDegraded\) \{ 1 \} else \{ 2 \}/);
});

test('Browser Intelligence refuses a non-loopback inference upstream', () => {
  assert.throws(() => createDevtoolsSnapshotServer({
    inferenceUrl: 'https://example.com/v1/chat/completions'
  }), /loopback/);
});
