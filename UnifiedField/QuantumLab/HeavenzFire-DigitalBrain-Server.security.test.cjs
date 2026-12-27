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

test('Digital Brain sensory proxy updates only the selected Avatar Body cognitive state', { timeout: 20000 }, async t => {
  const root = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'hf-brain-body-bridge-'));
  const bodyPort = await freePort();
  const brainPort = await freePort();
  const bodyBase = 'http://127.0.0.1:' + bodyPort;
  const brainBase = 'http://127.0.0.1:' + brainPort;
  let bodyError = '';
  let brainError = '';
  const body = spawn(process.execPath, [path.join(__dirname, '..', 'AvatarBody', 'avatar-body-server.cjs')], {
    env: { ...process.env, HEAVENZFIRE_AVATAR_BODY_PORT: String(bodyPort), HEAVENZFIRE_STATE_ROOT: root, HEAVENZFIRE_AGENT_EMBODIMENTS: path.join(root, 'identities.json') },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  body.stderr.on('data', chunk => { bodyError += chunk.toString(); });
  const brain = spawn(process.execPath, [path.join(__dirname, 'HeavenzFire-DigitalBrain-Server.cjs')], {
    env: {
      ...process.env,
      HEAVENZFIRE_DIGITAL_BRAIN_PORT: String(brainPort),
      HEAVENZFIRE_AVATAR_BODY_URL: bodyBase,
      HEAVENZFIRE_BRAIN_MEMORY_FILE: path.join(root, 'brain-memory.jsonl'),
      HEAVENZFIRE_BRAIN_STATE_FILE: path.join(root, 'brain-state.json')
    },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  brain.stderr.on('data', chunk => { brainError += chunk.toString(); });
  async function wait(url, child, errors) {
    for (let i = 0; i < 80; i += 1) {
      if (child.exitCode !== null) throw new Error('service_exited: ' + errors());
      try { const response = await fetch(url); if (response.ok) return; } catch {}
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('service_start_timeout: ' + errors());
  }
  try {
    await wait(bodyBase + '/health', body, () => bodyError);
    await wait(brainBase + '/api/health', brain, () => brainError);
    const response = await fetch(brainBase + '/api/body/perception', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        agentId: 'architect',
        sensorId: 'digital-brain.sensory',
        type: 'visual',
        data: { scene: 'local camera observation', cameraActive: true, semanticDecision: 'ABSTAIN' }
      })
    });
    assert.equal(response.status, 201, await response.clone().text());
    assert.equal((await response.json()).via, 'digital-brain-body-proxy');
    const cognition = await (await fetch(bodyBase + '/api/agents/architect/cognition')).json();
    assert.equal(cognition.cognition.tick, 1);
    assert.equal(cognition.cognition.lastSignalType, 'observe');
    const observations = await (await fetch(bodyBase + '/api/observations?agentId=architect')).json();
    assert.equal(observations.observations.length, 1);
    assert.equal(observations.observations[0].data.semanticDecision, 'ABSTAIN');
    assert.equal(JSON.stringify(observations).includes('image/jpeg'), false);
  } finally {
    for (const child of [brain, body]) {
      if (child.exitCode === null) {
        const exited = new Promise(resolve => child.once('exit', resolve));
        child.kill('SIGTERM');
        await exited;
      }
    }
    require('node:fs').rmSync(root, { recursive: true, force: true });
  }
});

test('Digital Brain reports corrupt episodic memory as unavailable and refuses chat writes', { timeout: 12000 }, async t => {
  const fs = require('node:fs');
  const os = require('node:os');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-brain-memory-failclosed-'));
  const port = await freePort();
  const memoryFile = path.join(root, 'brain-memory.jsonl');
  fs.writeFileSync(memoryFile, '{broken}\\n', 'utf8');
  const child = spawn(process.execPath, [path.join(__dirname, 'HeavenzFire-DigitalBrain-Server.cjs')], {
    env: {
      ...process.env,
      HEAVENZFIRE_DIGITAL_BRAIN_PORT: String(port),
      HEAVENZFIRE_BRAIN_MEMORY_FILE: memoryFile,
      HEAVENZFIRE_BRAIN_STATE_FILE: path.join(root, 'brain-state.json')
    },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let errors = '';
  child.stderr.on('data', chunk => { errors += chunk.toString(); });
  const base = 'http://127.0.0.1:' + port;
  try {
    let ready = false;
    for (let i = 0; i < 80; i += 1) {
      if (child.exitCode !== null) throw new Error('digital_brain_exited: ' + errors);
      try { const response = await fetch(base + '/api/health'); if (response.ok) { ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(ready, true, errors);
    const health = await (await fetch(base + '/api/health')).json();
    assert.equal(health.state.memoryAvailable, false);
    assert.equal(health.state.memoryCount, null);
    assert.equal(health.state.memoryError, 'memory_log_invalid_line_1');
    const memory = await fetch(base + '/api/memory');
    assert.equal(memory.status, 503);
    assert.equal((await memory.json()).error, 'memory_integrity_failure');
    const chat = await fetch(base + '/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'Do not infer from corrupt memory.' })
    });
    assert.equal(chat.status, 503);
    assert.equal((await chat.json()).error, 'memory_unavailable');
    assert.equal(fs.readFileSync(memoryFile, 'utf8'), '{broken}\\n');
  } finally {
    if (child.exitCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill('SIGTERM');
      await exited;
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});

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
