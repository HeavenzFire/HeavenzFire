'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

const bridgePath = path.join(__dirname, 'heavenzfire-mesh-bridge.cjs');
const TEST_TOKEN = 'mesh-bridge-test-token-0123456789abcdef0123456789abcdef';

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function withBridge(options, fn) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-mesh-bridge-'));
  const journal = options.journal || path.join(directory, 'tasks.jsonl');
  const port = await freePort();
  const env = { ...process.env, HEAVENZFIRE_MESH_PORT: String(port), HEAVENZFIRE_MESH_JOURNAL: journal };
  delete env.HEAVENZFIRE_MESH_BEARER_TOKEN;
  if (options.token) env.HEAVENZFIRE_MESH_BEARER_TOKEN = options.token;
  const child = spawn(process.execPath, [bridgePath], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk.toString(); });
  child.stderr.on('data', chunk => { output += chunk.toString(); });
  const base = 'http://127.0.0.1:' + port;
  try {
    let healthy = false;
    for (let i = 0; i < 60; i++) {
      if (child.exitCode !== null) throw new Error('bridge exited before ready: ' + output);
      try {
        const response = await fetch(base + '/health');
        if (response.ok && (await response.json()).ok) { healthy = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(healthy, true, 'bridge did not become healthy: ' + output);
    await fn({ base, journal, child });
  } finally {
    if (child.exitCode === null) {
      child.kill();
      await Promise.race([
        new Promise(resolve => child.once('exit', resolve)),
        new Promise(resolve => setTimeout(resolve, 1500))
      ]);
    }
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test('enqueue fails closed when no bearer credential is configured', async () => {
  await withBridge({}, async ({ base }) => {
    const response = await fetch(base + '/api/mesh/enqueue', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'hash_task', payload: { input: 'blocked', rounds: 1 } })
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'mesh_auth_not_configured');
  });
});

test('enqueue requires bearer auth and persists idempotency across restart', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-mesh-replay-'));
  const journal = path.join(directory, 'tasks.jsonl');
  const clientTaskId = 'auth-replay-test-0001';
  let originalTaskId;
  try {
    await withBridge({ token: TEST_TOKEN, journal }, async ({ base }) => {
      const missing = await fetch(base + '/api/mesh/enqueue', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'hash_task', client_task_id: clientTaskId, payload: { input: 'persisted', rounds: 1 } })
      });
      assert.equal(missing.status, 401);
      const wrong = await fetch(base + '/api/mesh/enqueue', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer incorrect-token' },
        body: JSON.stringify({ type: 'hash_task', client_task_id: clientTaskId, payload: { input: 'persisted', rounds: 1 } })
      });
      assert.equal(wrong.status, 401);
      const accepted = await fetch(base + '/api/mesh/enqueue', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + TEST_TOKEN },
        body: JSON.stringify({ type: 'hash_task', client_task_id: clientTaskId, payload: { input: 'persisted', rounds: 1 } })
      });
      assert.equal(accepted.status, 202);
      originalTaskId = (await accepted.json()).task_id;
      let task;
      for (let i = 0; i < 40; i++) {
        const response = await fetch(base + '/api/mesh/task?task_id=' + encodeURIComponent(originalTaskId));
        task = (await response.json()).task;
        if (task.status === 'completed' || task.status === 'failed') break;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.equal(task.status, 'completed');
      assert.equal(task.result.algorithm, 'iterated-sha256');
    });
    const beforeRestartLines = fs.readFileSync(journal, 'utf8').trim().split(/\r?\n/).length;
    assert.equal(beforeRestartLines, 3);
    await withBridge({ token: TEST_TOKEN, journal }, async ({ base }) => {
      const replay = await fetch(base + '/api/mesh/enqueue', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + TEST_TOKEN },
        body: JSON.stringify({ type: 'hash_task', client_task_id: clientTaskId, payload: { input: 'changed-payload-must-not-reexecute', rounds: 1 } })
      });
      assert.equal(replay.status, 200);
      const body = await replay.json();
      assert.equal(body.duplicate, true);
      assert.equal(body.task_id, originalTaskId);
      assert.equal((await (await fetch(base + '/api/mesh/tasks')).json()).tasks.length, 1);
    });
    const afterRestartLines = fs.readFileSync(journal, 'utf8').trim().split(/\r?\n/).length;
    assert.equal(afterRestartLines, beforeRestartLines);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});