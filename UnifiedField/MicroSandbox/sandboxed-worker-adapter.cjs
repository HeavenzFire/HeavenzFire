'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createMicroSandbox } = require('./docker-sandbox.cjs');

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_ITERATIONS = 100000;

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function validateTask(task) {
  if (!task || task.schema !== 'heavenzfire.worker-task.v1' ||
      typeof task.taskId !== 'string' || !ID_RE.test(task.taskId) ||
      task.handler !== 'sha256.v1' ||
      typeof task.seed !== 'string' || task.seed.length < 1 || task.seed.length > 256 ||
      !Number.isSafeInteger(task.iterations) || task.iterations < 1 ||
      task.iterations > MAX_ITERATIONS) {
    throw new TypeError('sandbox_worker_task_invalid');
  }
  return task;
}

async function runSandboxedWorkerTask({ image, task, timeoutMs = 30000, signal, sandbox, sampleResources = false, resourceSampleIntervalMs = 200 } = {}) {
  validateTask(task);
  if (signal !== undefined && (!signal || typeof signal.addEventListener !== 'function' || typeof signal.aborted !== 'boolean')) {
    throw new TypeError('sandbox_worker_abort_signal_invalid');
  }
  if (signal && signal.aborted) throw new Error('sandbox_worker_cancelled');
  const executor = sandbox || createMicroSandbox({ image });
  if (!executor || typeof executor.run !== 'function') throw new TypeError('sandbox_executor_invalid');
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-worker-task-'));
  try {
    const runnerPath = path.join(workspace, 'sandboxed-worker.cjs');
    const inputPath = path.join(workspace, 'task.json');
    const runner = await fs.readFile(path.join(__dirname, 'sandboxed-worker.cjs'));
    const input = JSON.stringify(task) + '\n';
    await fs.writeFile(runnerPath, runner, { mode: 0o444, flag: 'wx' });
    await fs.writeFile(inputPath, input, { mode: 0o444, flag: 'wx' });
    const result = await executor.run({
      workspace,
      profile: 'node-worker',
      paths: ['sandboxed-worker.cjs'],
      inputPath: 'task.json',
      timeoutMs,
      signal,
      sampleResources,
      resourceSampleIntervalMs
    });
    if (!result || result.passed !== true || result.exitCode !== 0) {
      const reason = result && result.stderr === 'sandbox_cancelled' ? 'cancelled' :
        result && result.stderr === 'sandbox_timeout' ? 'timeout' : 'execution_failed';
      throw new Error('sandbox_worker_' + reason + ':' + (result && result.exitCode));
    }
    let output;
    try { output = JSON.parse(String(result.stdout || '').trim()); }
    catch { throw new Error('sandbox_worker_output_invalid_json'); }
    const expectedInputHash = sha256(JSON.stringify(task));
    if (!output || output.schema !== 'heavenzfire.worker-result.v1' ||
        output.taskId !== task.taskId || output.handler !== task.handler ||
        output.iterations !== task.iterations || output.inputSha256 !== expectedInputHash ||
        typeof output.output !== 'string' || !/^[a-f0-9]{64}$/.test(output.output) ||
        output.outputSha256 !== sha256(output.output) || output.status !== 'completed') {
      throw new Error('sandbox_worker_output_integrity_failed');
    }
    return Object.freeze({
      ...output,
      isolation: result.isolation,
      image: result.image,
      workspaceBytes: result.workspaceBytes,
      resourceMetrics: result.resourceMetrics || null
    });
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
}

module.exports = { runSandboxedWorkerTask, validateTask, sha256 };
