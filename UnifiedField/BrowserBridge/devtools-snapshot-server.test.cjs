'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDevtoolsSnapshotServer, EXTENSION_ORIGIN } = require('./devtools-snapshot-server.cjs');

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

test('Work queue requires explicit panel approval and accepts only indexed targets', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-work-approval-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const server = createDevtoolsSnapshotServer({
    port,
    snapshotPath: path.join(directory, 'latest.json'),
    eventsPath: path.join(directory, 'events.jsonl')
  });
  try {
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
    const extension = EXTENSION_ORIGIN;
    const enabled = await request(port, 'POST', '/api/work/session', {
      tabId: 7, url: 'https://example.com/editor', title: 'Work approval fixture'
    }, extension);
    assert.equal(enabled.status, 201);
    const sessionId = enabled.body.session.id;

    const queued = await request(port, 'POST', '/api/work/request', {
      sessionId, action: 'snapshot'
    });
    assert.equal(queued.status, 202);
    const requestId = queued.body.requestId;

    const pending = await request(port, 'GET', '/api/work/pending?sessionId=' + sessionId, undefined, extension);
    assert.equal(pending.status, 200);
    assert.equal(pending.body.request.id, requestId);
    const beforeApproval = await request(port, 'GET', '/api/work/next?sessionId=' + sessionId, undefined, extension);
    assert.equal(beforeApproval.status, 200);
    assert.equal(beforeApproval.body.request, null);

    const approved = await request(port, 'POST', '/api/work/approve', {
      sessionId, requestId, approved: true
    }, extension);
    assert.equal(approved.status, 200);
    assert.equal(approved.body.status, 'approved');

    const ready = await request(port, 'GET', '/api/work/next?sessionId=' + sessionId, undefined, extension);
    assert.equal(ready.status, 200);
    assert.equal(ready.body.request.id, requestId);

    const result = await request(port, 'POST', '/api/work/result', {
      sessionId, requestId, ok: true, result: { ok: true, page: { title: 'Fixture' } }
    }, extension);
    assert.equal(result.status, 200);
    assert.equal(result.body.status, 'completed');

    const status = await request(port, 'GET', '/api/work/requests/' + requestId);
    assert.equal(status.status, 200);
    assert.equal(status.body.request.status, 'completed');

    const invalidSelector = await request(port, 'POST', '/api/work/request', {
      sessionId, action: 'click', selector: 'button[type=submit]'
    });
    assert.equal(invalidSelector.status, 400);
    assert.match(invalidSelector.body.error, /numbered_target/);
    const oversizedFill = await request(port, 'POST', '/api/work/request', {
      sessionId, action: 'fill', selector: 'hf:0', value: 'x'.repeat(2001)
    });
    assert.equal(oversizedFill.status, 400);
    assert.match(oversizedFill.body.error, /over_2000_characters/);

    const rejectedQueue = await request(port, 'POST', '/api/work/request', {
      sessionId, action: 'fill', selector: 'hf:0', value: 'fixture'
    });
    assert.equal(rejectedQueue.status, 202);
    const rejected = await request(port, 'POST', '/api/work/approve', {
      sessionId, requestId: rejectedQueue.body.requestId, approved: false
    }, extension);
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.status, 'rejected');

    const closeQueue = await request(port, 'POST', '/api/work/request', {
      sessionId, action: 'snapshot'
    });
    assert.equal(closeQueue.status, 202);
    const closed = await request(port, 'POST', '/api/work/session/close', { sessionId }, extension);
    assert.equal(closed.status, 200);
    const cancelled = await request(port, 'GET', '/api/work/requests/' + closeQueue.body.requestId);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.request.status, 'cancelled');
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
