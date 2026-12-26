'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');

async function rawStatus(port, hostHeader, requestPath = '/api/health') {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    let response = '';
    socket.setTimeout(3000, () => socket.destroy(new Error('raw_http_timeout')));
    socket.on('connect', () => socket.write(
      'GET ' + requestPath + ' HTTP/1.1\r\nHost: ' + hostHeader + '\r\nConnection: close\r\n\r\n'
    ));
    socket.on('data', chunk => { response += chunk.toString('latin1'); });
    socket.on('end', () => {
      const match = response.match(/^HTTP\/1\.[01] ([0-9]{3})/);
      if (!match) return reject(new Error('raw_http_status_missing'));
      resolve(Number(match[1]));
    });
    socket.on('error', reject);
  });
}

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', error => error ? reject(error) : resolve()));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('Digital Brain server rejects DNS-rebinding Host and non-local Origin', { timeout: 15000 }, async () => {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(__dirname, 'HeavenzFire-DigitalBrain-Server.cjs')], {
    env: { ...process.env, HEAVENZFIRE_DIGITAL_BRAIN_PORT: String(port) },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk.toString(); });
  const base = 'http://127.0.0.1:' + port;
  let ready = false;
  try {
    for (let i = 0; i < 80; i += 1) {
      if (child.exitCode !== null) throw new Error('digital_brain_server_exited: ' + stderr);
      try {
        const response = await fetch(base + '/api/health');
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(ready, true, 'Digital Brain server did not become ready: ' + stderr);
    const localOrigin = 'http://127.0.0.1:' + port;
    assert.equal((await fetch(base + '/api/health', { headers: { Origin: localOrigin } })).status, 200);
    assert.equal((await fetch(base + '/api/health', { headers: { Origin: 'https://attacker.example' } })).status, 403);
    assert.equal(await rawStatus(port, 'attacker.example'), 403);
  } finally {
    if (child.exitCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill('SIGTERM');
      await exited;
    }
  }
});
