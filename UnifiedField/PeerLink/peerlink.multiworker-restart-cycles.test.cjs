'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const TOKEN = 'peerlink-multiworker-restart-test-' + 'x'.repeat(40);
const WORKERS = ['restart-cycle-worker-a', 'restart-cycle-worker-b'];
const TASKS = ['restart-cycle-task-a', 'restart-cycle-task-b'];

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
  await new Promise((resolve, reject) => {
    child.once('exit', resolve);
    child.once('error', reject);
    child.kill('SIGKILL');
  });
}

async function register(base, peerId, nonce) {
  const response = await request(base, '/v1/peers/register', TOKEN, {
    protocol_version: 2,
    peer_id: peerId,
    client_nonce: nonce.repeat(32),
    capabilities: ['inference.chat']
  });
  assert.equal(response.status, 200);
  return (await response.json()).session_token;
}

async function claim(base, session, peerId, taskId, expectedFence) {
  const response = await request(base, '/v1/peers/poll', session, { peer_id: peerId });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.task.task_id, taskId);
  assert.equal(body.fence_token, expectedFence);
  return body;
}

test('two workers survive repeated hard coordinator restarts with monotonic fencing', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'peerlink-multiworker-restarts-'));
  const journalPath = path.join(directory, 'events.jsonl');
  const children = [];
  const sessionsByCycle = [];
  const recoverySamplesMs = [];
  let coordinator;

  t.after(async () => {
    if (coordinator) await stopAbruptly(coordinator.child).catch(() => {});
    for (const child of children) await stopAbruptly(child).catch(() => {});
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const initialStart = performance.now();
  coordinator = await startCoordinator(journalPath);
  children.push(coordinator.child);

  for (let index = 0; index < TASKS.length; index++) {
    const queued = await request(coordinator.base, '/v1/tasks', TOKEN, {
      task: {
        task_id: TASKS[index],
        idempotency_key: 'restart-cycle-idem-' + index,
        type: 'inference.chat',
        payload: {
          model: 'restart-cycle-test-model',
          messages: [{ role: 'user', content: 'verify repeated coordinator restart recovery' }]
        }
      }
    });
    assert.equal(queued.status, 202);
  }

  const initialSessions = [];
  for (let i = 0; i < WORKERS.length; i++) {
    initialSessions.push(await register(coordinator.base, WORKERS[i], 'A' + i));
  }
  sessionsByCycle.push(initialSessions);

  const firstClaims = [];
  for (let i = 0; i < WORKERS.length; i++) {
    firstClaims.push(await claim(coordinator.base, initialSessions[i], WORKERS[i], TASKS[i], 1));
  }

  // Two hard process terminations. Each replacement must replay the same
  // journal, revoke all in-memory sessions, and advance each task's fence.
  for (let cycle = 2; cycle <= 3; cycle++) {
    await stopAbruptly(coordinator.child);
    coordinator = await startCoordinator(journalPath);
    children.push(coordinator.child);

    for (const taskId of TASKS) {
      const response = await request(coordinator.base, '/v1/tasks/' + taskId, TOKEN, null, 'GET');
      assert.equal(response.status, 200);
      assert.equal((await response.json()).task.status, 'QUEUED');
    }

    const previousSessions = sessionsByCycle[cycle - 2];
    for (let i = 0; i < WORKERS.length; i++) {
      const revoked = await request(coordinator.base, '/v1/peers/heartbeat', previousSessions[i], {
        peer_id: WORKERS[i]
      });
      assert.equal(revoked.status, 401);
    }

    const freshSessions = [];
    for (let i = 0; i < WORKERS.length; i++) {
      freshSessions.push(await register(coordinator.base, WORKERS[i], String.fromCharCode(64 + cycle) + i));
    }
    sessionsByCycle.push(freshSessions);

    for (let i = 0; i < WORKERS.length; i++) {
      await claim(coordinator.base, freshSessions[i], WORKERS[i], TASKS[i], cycle);
    }
    recoverySamplesMs.push(performance.now() - initialStart);
  }

  const currentSessions = sessionsByCycle[2];

  // A current session with a prior-cycle fence must still be rejected.
  const staleFence = await request(coordinator.base, '/v1/peers/result', currentSessions[0], {
    peer_id: WORKERS[0],
    task_id: TASKS[0],
    fence_token: 2,
    ok: true,
    result: { response: 'prior-cycle fencing token must not commit' }
  });
  assert.equal(staleFence.status, 409);
  assert.equal((await staleFence.json()).error, 'task_fence_token_mismatch');

  for (let i = 0; i < WORKERS.length; i++) {
    const result = await request(coordinator.base, '/v1/peers/result', currentSessions[i], {
      peer_id: WORKERS[i],
      task_id: TASKS[i],
      fence_token: 3,
      ok: true,
      result: { response: 'committed after repeated coordinator restarts', worker: WORKERS[i] }
    });
    assert.equal(result.status, 200);
  }

  for (let i = 0; i < TASKS.length; i++) {
    const response = await request(coordinator.base, '/v1/tasks/' + TASKS[i], TOKEN, null, 'GET');
    assert.equal(response.status, 200);
    const task = (await response.json()).task;
    assert.equal(task.status, 'COMPLETED');
    assert.equal(task.peer_id, WORKERS[i]);
    assert.equal(task.fence_token, 3);
    assert.equal(task.result.worker, WORKERS[i]);
  }

  const journal = fs.readFileSync(journalPath, 'utf8');
  for (const taskId of TASKS) {
    const claims = journal.split(/\r?\n/).filter(line => {
      try {
        const event = JSON.parse(line);
        return event.kind === 'task_claimed' && event.task_id === taskId;
      } catch { return false; }
    }).map(line => JSON.parse(line).fence_token);
    assert.deepEqual(claims, [1, 2, 3]);
  }

  assert.equal(recoverySamplesMs.length, 2);
  assert.ok(recoverySamplesMs.every(value => Number.isFinite(value) && value >= 0));
  console.log('PEERLINK_RECOVERY_OBSERVATIONS ' + JSON.stringify({
    workers: WORKERS.length,
    tasks: TASKS.length,
    hardCoordinatorRestarts: 2,
    fenceSequencePerTask: [1, 2, 3],
    elapsedFromInitialStartToRecoveryClaimsMs: recoverySamplesMs
  }));
});
