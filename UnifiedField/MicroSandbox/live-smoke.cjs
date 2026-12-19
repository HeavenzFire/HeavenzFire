'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createMicroSandbox } = require('./docker-sandbox.cjs');
const { runSandboxedWorkerTask } = require('./sandboxed-worker-adapter.cjs');

async function runCancellationAcceptance({ sandbox, targetDir }) {
  const hangTestPath = path.join(targetDir, 'cancel.test.cjs');
  await fs.writeFile(hangTestPath,
    "const test = require('node:test'); setInterval(() => {}, 1000); test('must remain alive until caller cancellation', async () => new Promise(() => {}));\n",
    { mode: 0o444, flag: 'wx' });
  const controller = new AbortController();
  const cancelTimer = setTimeout(() => controller.abort(), 3000);
  try {
    const result = await sandbox.run({
      workspace: path.resolve(targetDir, '..', '..', '..'),
      profile: 'node-test',
      paths: ['UnifiedField/MicroSandbox/cancel.test.cjs'],
      timeoutMs: 30000,
      signal: controller.signal
    });
    if (!controller.signal.aborted || result.exitCode !== 130 ||
        result.cleanup !== 'removed' || result.passed) {
      throw new Error('microsandbox_cancellation_cleanup_failed:exit=' +
        result.exitCode + ':cleanup=' + result.cleanup);
    }
    return Object.freeze({
      exitCode: result.exitCode,
      cleanup: result.cleanup,
      passed: result.passed
    });
  } finally {
    clearTimeout(cancelTimer);
  }
}

async function runBoundedBatch({ image, taskCount, concurrency }) {
  if (!Number.isInteger(taskCount) || taskCount < 1 ||
      !Number.isInteger(concurrency) || concurrency < 1 || concurrency > 10) {
    throw new RangeError('sandbox scale batch must use 1..10 concurrent containers');
  }
  const startedAt = process.hrtime.bigint();
  let next = 0;
  let inFlight = 0;
  let peakInFlight = 0;
  const results = new Array(taskCount);
  async function consume() {
    while (true) {
      const index = next++;
      if (index >= taskCount) return;
      inFlight++;
      peakInFlight = Math.max(peakInFlight, inFlight);
      try {
        results[index] = await runSandboxedWorkerTask({
          image,
          task: {
            schema: 'heavenzfire.worker-task.v1',
            taskId: 'scale-' + taskCount + '-' + String(index + 1).padStart(4, '0'),
            handler: 'sha256.v1',
            seed: 'heavenzfire-scale-' + taskCount + '-' + index,
            iterations: 128
          },
          timeoutMs: 30000
        });
      } finally {
        inFlight--;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, taskCount) }, consume));
  const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
  const completed = results.filter(result => result && result.status === 'completed').length;
  const uniqueTaskIds = new Set(results.map(result => result && result.taskId));
  const validDigests = results.every(result =>
    result && /^[a-f0-9]{64}$/.test(result.outputSha256));
  if (completed !== taskCount || uniqueTaskIds.size !== taskCount || !validDigests ||
      peakInFlight > concurrency) {
    throw new Error('microsandbox_scale_batch_integrity_failed:tasks=' + taskCount +
      ':completed=' + completed + ':unique=' + uniqueTaskIds.size +
      ':peak=' + peakInFlight);
  }
  return Object.freeze({
    tasks: taskCount,
    concurrencyLimit: concurrency,
    peakInFlight,
    completed,
    failed: taskCount - completed,
    elapsedMs: Math.round(elapsedMs * 100) / 100,
    tasksPerSecond: Math.round((completed / (elapsedMs / 1000)) * 100) / 100,
    uniqueTaskIds: uniqueTaskIds.size,
    digestIntegrity: validDigests
  });
}

async function runLiveSmoke(options = {}) {
  const image = options.image || process.env.HF_MICROSANDBOX_IMAGE;
  if (!image) throw new Error('HF_MICROSANDBOX_IMAGE must contain the built immutable image ID');
  const repo = path.resolve(options.repo || path.join(__dirname, '..', '..'));
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-live-'));
  const files = ['docker-sandbox.cjs', 'docker-sandbox.test.cjs', 'sandboxed-worker.cjs',
    'sandboxed-worker-adapter.cjs', 'sandboxed-worker.test.cjs'];
  try {
    const targetDir = path.join(workspace, 'UnifiedField', 'MicroSandbox');
    await fs.mkdir(targetDir, { recursive: true });
    for (const name of files) {
      await fs.copyFile(path.join(repo, 'UnifiedField', 'MicroSandbox', name), path.join(targetDir, name));
    }
    const sandbox = createMicroSandbox({ image });
    const tests = await sandbox.run({
      workspace,
      profile: 'node-test',
      paths: ['UnifiedField/MicroSandbox/docker-sandbox.test.cjs',
        'UnifiedField/MicroSandbox/sandboxed-worker.test.cjs'],
      timeoutMs: 120000
    });
    if (!tests.passed) throw new Error('microsandbox_live_tests_failed:exit=' + tests.exitCode + ':' + String(tests.stderr || '').slice(0, 1000));

    const timeoutTestPath = path.join(targetDir, 'timeout.test.cjs');
    await fs.writeFile(timeoutTestPath,
      "const test = require('node:test'); setInterval(() => {}, 1000); test('must be terminated by the host timeout', async () => new Promise(() => {}));\n",
      { mode: 0o444, flag: 'wx' });
    const timeout = await sandbox.run({
      workspace,
      profile: 'node-test',
      paths: ['UnifiedField/MicroSandbox/timeout.test.cjs'],
      timeoutMs: 1000
    });
    if (timeout.exitCode !== 124 || timeout.cleanup !== 'removed' || timeout.passed) {
      throw new Error('microsandbox_timeout_cleanup_failed:exit=' + timeout.exitCode + ':cleanup=' + timeout.cleanup);
    }

    const cancellation = await runCancellationAcceptance({ sandbox, targetDir });
    const worker = await runSandboxedWorkerTask({
      image,
      task: { schema: 'heavenzfire.worker-task.v1', taskId: 'live-smoke-001',
        handler: 'sha256.v1', seed: 'heavenzfire-live-smoke', iterations: 128 },
      timeoutMs: 30000
    });
    const scale = [];
    for (const batch of [
      { taskCount: 2, concurrency: 2 },
      { taskCount: 10, concurrency: 10 },
      { taskCount: 100, concurrency: 10 }
    ]) {
      scale.push(await runBoundedBatch({ image, ...batch }));
    }
    return Object.freeze({
      schema: 'heavenzfire.microsandbox-live-acceptance.v2',
      image,
      testExitCode: tests.exitCode,
      testsPassed: tests.passed,
      timeoutExitCode: timeout.exitCode,
      timeoutCleanup: timeout.cleanup,
      cancellationExitCode: cancellation.exitCode,
      cancellationCleanup: cancellation.cleanup,
      workerTaskId: worker.taskId,
      workerOutputSha256: worker.outputSha256,
      workerIsolation: worker.isolation,
      workerPassed: worker.status === 'completed',
      scale
    });
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
}

async function main() {
  const result = await runLiveSmoke();
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write('MICROSANDBOX_LIVE_FAILED=' + String(error.message || error) + '\n');
    process.exitCode = 1;
  });
}

module.exports = { runLiveSmoke, runBoundedBatch, runCancellationAcceptance };
