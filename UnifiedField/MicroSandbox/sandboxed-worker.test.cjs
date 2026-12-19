'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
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
