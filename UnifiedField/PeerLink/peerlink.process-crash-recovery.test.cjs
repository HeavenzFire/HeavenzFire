'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TOKEN = 'peerlink-process-crash-test-' + 'x'.repeat(40);

function startCoordinator(journalPath) {
  const source = [
    "'use strict';",
    "const { createPeerLinkHub } = require('./UnifiedField/PeerLink/peerlink-hub.cjs');",
    "const hub = createPeerLinkHub({ token: process.env.PEERLINK_TEST_TOKEN, host: '127.0.0.1', port: 0, journalPath: process.env.PEERLINK_TEST_JOURNAL, leaseMs: 10000 });",
    "hub.listen().then(address => process.stdout.write(JSON.stringify({ port: address.port }) + '\\n')).catch(error => { process.stderr.write(String(error.stack || error)); process.exit(1); });"
  ].join('\n');
  const child = spawn(process.execPath, ['-e', source], {
    cwd: process.cwd(),
    env: { ...process.env, PEERLINK_TEST_TOKEN: TOKEN, PEERLINK_TEST_JOURNAL: journalPath },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  return new Promise((resolve, reject) => {
    let output = '';
    let errors = '';
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('coordinator_start_timeout: ' + errors));
    }, 10000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      output += chunk;
      const newline = output.indexOf('\n');
      if (newline < 0) return;
      clearTimeout(timeout);
      try {
        const ready = JSON.parse(output.slice(0, newline));
        resolve({ child, base: 'http://127.0.0.1:' + ready.port + '/' });
      } catch (error) {
        child.kill('SIGKILL');
        reject(new Error('coordinator_invalid_ready_message: ' + error.message));
      }
    });
    child.stderr.on('data', chunk => { errors += chunk; });
    child.once('error', error => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('exit', code => {
      if (code !== null && output.indexOf('\n') < 0) {
        clearTimeout(timeout);
        reject(new Error('coordinator_exited_before_ready: ' + code + ' ' + errors));
      }
    });
  });
}

function request(base, route, bearer, body, method = 'POST') {
  return fetch(new URL(route, base), {
    method,
    headers: {
      authorization: 'Bearer ' + bearer,
      ...(body ? { 'content-type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

async function stopAbruptly(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill('SIGKILL');
  await new Promise((resolve, reject) => {
    child.once('exit', resolve);
    child.once('error', reject);
  });
}

test('hard coordinator process restart restores leased work, revokes old sessions, and preserves fencing', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'peerlink-process-crash-'));
  const journalPath = path.join(directory, 'events.jsonl');
  let first;
  let restarted;
  t.after(async () => {
    if (first) await stopAbruptly(first.child).catch(() => {});
    if (restarted) await stopAbruptly(restarted.child).catch(() => {});
    fs.rmSync(directory, { recursive: true, force: true });
  });

  first = await startCoordinator(journalPath);
  const registration = await request(first.base, '/v1/peers/register', TOKEN, {
    protocol_version: 2,
    peer_id: 'process-restart-worker',
    client_nonce: 'P'.repeat(32),
    capabilities: ['inference.chat'],
    resources: {
      cpu_count: 4,
      total_memory_bytes: 8 * 1024 * 1024 * 1024,
      available_memory_bytes: 4 * 1024 * 1024 * 1024,
      backend_slots: 1,
      active_workers: 0
    }
  });
  assert.equal(registration.status, 200);
  const oldSession = (await registration.json()).session_token;

  const queued = await request(first.base, '/v1/tasks', TOKEN, {
    task: {
      task_id: 'process-crash-recovery-task',
      idempotency_key: 'process-crash-recovery-idem-01',
      type: 'inference.chat',
      payload: { model: 'restart-test-model', messages: [{ role: 'user', content: 'survive coordinator process termination' }] }
    }
  });
  assert.equal(queued.status, 202);

  const firstClaimResponse = await request(first.base, '/v1/peers/poll', oldSession, {
    peer_id: 'process-restart-worker'
  });
  assert.equal(firstClaimResponse.status, 200);
  const firstClaim = await firstClaimResponse.json();
  assert.equal(firstClaim.fence_token, 1);
  assert.equal(firstClaim.task.task_id, 'process-crash-recovery-task');

  // Terminate the coordinator process without calling hub.close(); the journal
  // is the only durable state carried into the replacement process.
  await stopAbruptly(first.child);
  restarted = await startCoordinator(journalPath);

  const oldSessionHeartbeat = await request(restarted.base, '/v1/peers/heartbeat', oldSession, {
    peer_id: 'process-restart-worker'
  });
  assert.equal(oldSessionHeartbeat.status, 401);
  assert.equal((await oldSessionHeartbeat.json()).error, 'unauthorized');

  const recovered = await request(restarted.base, '/v1/tasks/process-crash-recovery-task', TOKEN, null, 'GET');
  assert.equal(recovered.status, 200);
  const recoveredTask = (await recovered.json()).task;
  assert.equal(recoveredTask.status, 'QUEUED');
  assert.equal(recoveredTask.fence_token, 1);

  const duplicateQueue = await request(restarted.base, '/v1/tasks', TOKEN, {
    task: {
      task_id: 'process-crash-recovery-task-duplicate',
      idempotency_key: 'process-crash-recovery-idem-01',
      type: 'inference.chat',
      payload: { model: 'restart-test-model', messages: [{ role: 'user', content: 'duplicate must not enqueue' }] }
    }
  });
  assert.equal(duplicateQueue.status, 200);
  assert.equal((await duplicateQueue.json()).duplicate, true);

  const registrationAgain = await request(restarted.base, '/v1/peers/register', TOKEN, {
    protocol_version: 2,
    peer_id: 'process-restart-worker',
    client_nonce: 'Q'.repeat(32),
    capabilities: ['inference.chat']
  });
  assert.equal(registrationAgain.status, 200);
  const newSession = (await registrationAgain.json()).session_token;
  assert.notEqual(newSession, oldSession);

  const secondClaimResponse = await request(restarted.base, '/v1/peers/poll', newSession, {
    peer_id: 'process-restart-worker'
  });
  assert.equal(secondClaimResponse.status, 200);
  const secondClaim = await secondClaimResponse.json();
  assert.equal(secondClaim.task.task_id, 'process-crash-recovery-task');
  assert.equal(secondClaim.fence_token, 2);

  const staleResult = await request(restarted.base, '/v1/peers/result', oldSession, {
    peer_id: 'process-restart-worker',
    task_id: 'process-crash-recovery-task',
    fence_token: firstClaim.fence_token,
    ok: true,
    result: { response: 'old process session must not commit' }
  });
  assert.equal(staleResult.status, 401);

  const acceptedResult = await request(restarted.base, '/v1/peers/result', newSession, {
    peer_id: 'process-restart-worker',
    task_id: 'process-crash-recovery-task',
    fence_token: secondClaim.fence_token,
    ok: true,
    result: { response: 'recovered and committed by replacement coordinator' }
  });
  assert.equal(acceptedResult.status, 200);

  const duplicateResult = await request(restarted.base, '/v1/peers/result', newSession, {
    peer_id: 'process-restart-worker',
    task_id: 'process-crash-recovery-task',
    fence_token: secondClaim.fence_token,
    ok: true,
    result: { response: 'duplicate completion must fail' }
  });
  assert.equal(duplicateResult.status, 409);

  const finalResponse = await request(restarted.base, '/v1/tasks/process-crash-recovery-task', TOKEN, null, 'GET');
  assert.equal(finalResponse.status, 200);
  const finalTask = (await finalResponse.json()).task;
  assert.equal(finalTask.status, 'COMPLETED');
  assert.equal(finalTask.peer_id, 'process-restart-worker');
  assert.equal(finalTask.fence_token, 2);
  assert.equal(finalTask.result.response, 'recovered and committed by replacement coordinator');

  const journal = fs.readFileSync(journalPath, 'utf8');
  assert.match(journal, /"kind":"task_queued"/);
  assert.match(journal, /"kind":"task_claimed".*"fence_token":1/);
  assert.match(journal, /"kind":"task_claimed".*"fence_token":2/);
  assert.match(journal, /"kind":"task_result".*"fence_token":2/);
});
