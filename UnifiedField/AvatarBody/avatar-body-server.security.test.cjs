'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const http = require('node:http');
const path = require('node:path');

async function rawGet(url, headers) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers }, response => { response.resume(); resolve(response); });
    req.on('error', reject);
  });
}

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', error => error ? reject(error) : resolve()));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('Avatar Body server rejects DNS rebinding and enforces explicit local CORS origins', { timeout: 15000 }, async () => {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(__dirname, 'avatar-body-server.cjs')], {
    env: { ...process.env, HEAVENZFIRE_AVATAR_BODY_PORT: String(port) },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk.toString(); });
  const base = 'http://127.0.0.1:' + port;
  let ready = false;
  try {
    for (let i = 0; i < 80; i += 1) {
      if (child.exitCode !== null) throw new Error('avatar_body_server_exited: ' + stderr);
      try {
        const response = await fetch(base + '/health');
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(ready, true, 'Avatar Body server did not become ready: ' + stderr);

    const localOrigin = 'http://127.0.0.1:8797';
    const allowed = await fetch(base + '/health', { headers: { Origin: localOrigin } });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get('access-control-allow-origin'), localOrigin);

    const badOrigin = await rawGet(base + '/health', { Origin: 'https://attacker.example' });
    assert.equal(badOrigin.statusCode, 403);
    const badHost = await rawGet(base + '/health', { Host: 'attacker.example' });
    assert.equal(badHost.statusCode, 403);

    const preflight = await fetch(base + '/api/move', {
      method: 'OPTIONS',
      headers: { Origin: localOrigin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' }
    });
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get('access-control-allow-methods'), /POST/);

    const moved = await fetch(base + '/api/move', {
      method: 'POST', headers: { Origin: localOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta: { x: 0.1 }, source: 'dashboard', userConfirmed: true })
    });
    assert.equal(moved.status, 200);
    assert.equal((await moved.json()).ok, true);

    const physical = await fetch(base + '/api/move', {
      method: 'POST', headers: { Origin: localOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta: { x: 0.1 }, source: 'dashboard', userConfirmed: true, physicalActuation: true })
    });
    assert.equal(physical.status, 400);
    assert.equal((await physical.json()).ok, false);
  } finally {
    if (child.exitCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill('SIGTERM');
      await exited;
    }
  }
});
