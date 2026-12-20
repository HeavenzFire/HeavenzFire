'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { runSandboxedWorkerTask } = require('./sandboxed-worker-adapter.cjs');
const { runTask } = require('./sandboxed-worker.cjs');

function sha(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
const task = { schema: 'heavenzfire.worker-task.v1', taskId: 'task-001', handler: 'sha256.v1', seed: 'bounded-input', iterations: 12 };

test('fixed worker handler is deterministic and rejects unapproved handlers', () => {
  assert.deepEqual(runTask(task), runTask(task));
  assert.throws(() => runTask({ ...task, handler: 'shell.exec' }), /sandbox_worker_task_invalid/);
  assert.throws(() => runTask({ ...task, iterations: 100001 }), /sandbox_worker_task_invalid/);
});

test('adapter stages a fixed handler and validates returned task evidence', async () => {
  let invocation;
  const output = 'a'.repeat(64);
  const sandbox = { run: async options => {
    invocation = options;
    return { passed: true, exitCode: 0, stdout: JSON.stringify({
      schema: 'heavenzfire.worker-result.v1', taskId: task.taskId, handler: task.handler,
      iterations: task.iterations, inputSha256: sha(JSON.stringify(task)),
      output, outputSha256: sha(output), status: 'completed'
    }), isolation: 'docker-container-network-disabled-readonly-staged-workspace',
    image: 'sha256:' + 'a'.repeat(64), workspaceBytes: 10 };
  }};
  const result = await runSandboxedWorkerTask({ task, sandbox });
  assert.equal(invocation.profile, 'node-worker');
  assert.deepEqual(invocation.paths, ['sandboxed-worker.cjs']);
  assert.equal(invocation.inputPath, 'task.json');
  assert.equal(invocation.signal, undefined);
  assert.equal(result.outputSha256, sha(output));
  assert.equal(result.isolation, 'docker-container-network-disabled-readonly-staged-workspace');
});

test('adapter rejects malformed task before invoking executor', async () => {
  let called = false;
  await assert.rejects(runSandboxedWorkerTask({
    task: { ...task, handler: 'shell.exec' },
    sandbox: { run: async () => { called = true; return {}; } }
  }), /sandbox_worker_task_invalid/);
  assert.equal(called, false);
});

test('adapter rejects nonzero sandbox result', async () => {
  await assert.rejects(runSandboxedWorkerTask({
    task, sandbox: { run: async () => ({ passed: false, exitCode: 125 }) }
  }), /sandbox_worker_execution_failed/);
});

test('adapter distinguishes timeout and cancellation from ordinary worker failures', async () => {
  await assert.rejects(runSandboxedWorkerTask({
    task, sandbox: { run: async () => ({ passed: false, exitCode: 124, stderr: 'sandbox_timeout' }) }
  }), /sandbox_worker_timeout/);
  await assert.rejects(runSandboxedWorkerTask({
    task, sandbox: { run: async () => ({ passed: false, exitCode: 130, stderr: 'sandbox_cancelled' }) }
  }), /sandbox_worker_cancelled/);
});

test('adapter forwards cancellation signal and removes staged task files after failure', async () => {
  const before = new Set((await fs.readdir(os.tmpdir())).filter(name => name.startsWith('hf-worker-task-')));
  const controller = new AbortController();
  let receivedSignal;
  await assert.rejects(runSandboxedWorkerTask({
    task,
    signal: controller.signal,
    sandbox: { run: async options => {
      receivedSignal = options.signal;
      controller.abort();
      return { passed: false, exitCode: 130, stderr: 'sandbox_cancelled' };
    }}
  }), /sandbox_worker_cancelled/);
  assert.equal(receivedSignal, controller.signal);
  const after = (await fs.readdir(os.tmpdir())).filter(name => name.startsWith('hf-worker-task-'));
  assert.deepEqual(after.filter(name => !before.has(name)), []);
});

test('adapter rejects an already-aborted signal without starting the executor', async () => {
  const controller = new AbortController();
  controller.abort();
  let called = false;
  await assert.rejects(runSandboxedWorkerTask({
    task, signal: controller.signal,
    sandbox: { run: async () => { called = true; return {}; } }
  }), /sandbox_worker_cancelled/);
  assert.equal(called, false);
});

test('adapter rejects output with mismatched input or output digest', async () => {
  await assert.rejects(runSandboxedWorkerTask({
    task,
    sandbox: { run: async () => ({ passed: true, exitCode: 0, stdout: JSON.stringify({
      schema: 'heavenzfire.worker-result.v1', taskId: task.taskId, handler: task.handler,
      iterations: task.iterations, inputSha256: '0'.repeat(64), output: 'a'.repeat(64),
      outputSha256: '0'.repeat(64), status: 'completed'
    }) }) }
  }), /sandbox_worker_output_integrity_failed/);
});

test('adapter rejects corrupted task identity and invalid result schema', async () => {
  const valid = runTask(task);
  for (const corrupt of [
    { ...valid, taskId: 'another-task' },
    { ...valid, schema: 'unknown.worker-result.v9' },
    { ...valid, status: 'failed' },
    { ...valid, output: 'not-a-digest' }
  ]) {
    await assert.rejects(runSandboxedWorkerTask({
      task,
      sandbox: { run: async () => ({ passed: true, exitCode: 0, stdout: JSON.stringify(corrupt) }) }
    }), /sandbox_worker_output_integrity_failed/);
  }
});

test('adapter rejects malformed JSON evidence', async () => {
  await assert.rejects(runSandboxedWorkerTask({
    task, sandbox: { run: async () => ({ passed: true, exitCode: 0, stdout: '{corrupt' }) }
  }), /sandbox_worker_output_invalid_json/);
});
