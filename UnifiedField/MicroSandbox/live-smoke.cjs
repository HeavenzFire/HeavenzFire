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
      workspace: path.resolve(targetDir, '..', '..'),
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

function percentile(values, fraction) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)] * 100) / 100;
}

async function runBoundedBatch({ image, taskCount, concurrency, iterations = 128, batchId = 'scale-' + taskCount, sampleResources = false }) {
  if (!Number.isInteger(taskCount) || taskCount < 1 ||
      !Number.isInteger(concurrency) || concurrency < 1 || concurrency > 10 ||
      !Number.isInteger(iterations) || iterations < 1 || iterations > 100000 ||
      typeof batchId !== 'string' || !/^[A-Za-z0-9._-]{1,48}$/.test(batchId) || typeof sampleResources !== 'boolean') {
    throw new RangeError('invalid bounded sandbox batch configuration');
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
      const taskStartedAt = process.hrtime.bigint();
      try {
        const result = await runSandboxedWorkerTask({
          image,
          task: {
            schema: 'heavenzfire.worker-task.v1',
            taskId: batchId + '-' + String(index + 1).padStart(4, '0'),
            handler: 'sha256.v1',
            seed: 'heavenzfire-' + batchId + '-' + index,
            iterations
          },
          timeoutMs: 30000,
          sampleResources,
          resourceSampleIntervalMs: 100
        });
        results[index] = {
          result,
          latencyMs: Number(process.hrtime.bigint() - taskStartedAt) / 1e6
        };
      } finally {
        inFlight--;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, taskCount) }, consume));
  const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
  const completed = results.filter(item => item && item.result.status === 'completed').length;
  const uniqueTaskIds = new Set(results.map(item => item && item.result.taskId));
  const validDigests = results.every(item =>
    item && /^[a-f0-9]{64}$/.test(item.result.outputSha256));
  const latencies = results.map(item => item.latencyMs);
  const measuredResources = results
    .map(item => item.result.resourceMetrics)
    .filter(metrics => metrics && metrics.status === 'measured');
  const resourceMetrics = sampleResources
    ? Object.freeze({
        status: measuredResources.length ? 'measured' : 'unavailable',
        measuredContainers: measuredResources.length,
        sampleCount: measuredResources.reduce((total, metrics) => total + metrics.sampleCount, 0),
        peakCpuPercent: measuredResources.length ? Math.max(...measuredResources.map(metrics => metrics.peakCpuPercent)) : null,
        peakMemoryBytes: measuredResources.length ? Math.max(...measuredResources.map(metrics => metrics.peakMemoryBytes)) : null,
        memoryLimitBytes: measuredResources.length ? Math.max(...measuredResources.map(metrics => metrics.memoryLimitBytes)) : null,
        peakMemoryPercent: measuredResources.length ? Math.max(...measuredResources.map(metrics => metrics.peakMemoryPercent)) : null
      })
    : null;
  if (completed !== taskCount || uniqueTaskIds.size !== taskCount || !validDigests ||
      peakInFlight > concurrency) {
    throw new Error('microsandbox_scale_batch_integrity_failed:tasks=' + taskCount +
      ':completed=' + completed + ':unique=' + uniqueTaskIds.size +
      ':peak=' + peakInFlight);
  }
  return Object.freeze({
    batchId,
    tasks: taskCount,
    iterationsPerTask: iterations,
    concurrencyLimit: concurrency,
    peakInFlight,
    completed,
    failed: taskCount - completed,
    elapsedMs: Math.round(elapsedMs * 100) / 100,
    tasksPerSecond: Math.round((completed / (elapsedMs / 1000)) * 100) / 100,
    taskLatencyP50Ms: percentile(latencies, 0.50),
    taskLatencyP95Ms: percentile(latencies, 0.95),
    uniqueTaskIds: uniqueTaskIds.size,
    digestIntegrity: validDigests,
    resourceMetrics
  });
}

async function runResourceProbe({ sandbox, targetDir }) {
  const probePath = path.join(targetDir, 'resource-probe.test.cjs');
  await fs.writeFile(probePath,
    "const test = require('node:test'); const assert = require('node:assert/strict'); const crypto = require('node:crypto'); test('bounded resource probe holds a touched allocation while sampling', async () => { const buffer = Buffer.alloc(32 * 1024 * 1024, 0x5a); let digest = ''; for (let i = 0; i < 64; i++) digest = crypto.createHash('sha256').update(buffer).digest('hex'); await new Promise(resolve => setTimeout(resolve, 1500)); assert.equal(buffer.length, 32 * 1024 * 1024); assert.match(digest, /^[a-f0-9]{64}$/); });\n",
    { mode: 0o444, flag: 'wx' });
  const result = await sandbox.run({
    workspace: path.resolve(targetDir, '..', '..'),
    profile: 'node-test',
    paths: ['UnifiedField/MicroSandbox/resource-probe.test.cjs'],
    timeoutMs: 10000,
    sampleResources: true,
    resourceSampleIntervalMs: 100
  });
  if (!result.passed || !result.resourceMetrics ||
      result.resourceMetrics.status !== 'measured' ||
      result.resourceMetrics.sampleCount < 1 ||
      result.resourceMetrics.peakMemoryBytes < 16 * 1024 * 1024) {
    throw new Error('microsandbox_resource_sampling_unavailable:status=' +
      (result.resourceMetrics && result.resourceMetrics.status) +
      ':samples=' + (result.resourceMetrics && result.resourceMetrics.sampleCount) +
      ':peakMemoryBytes=' + (result.resourceMetrics && result.resourceMetrics.peakMemoryBytes));
  }
  return Object.freeze({
    probeType: 'bounded-node-test-known-allocation',
    allocationBytes: 32 * 1024 * 1024,
    exitCode: result.exitCode,
    cleanup: result.cleanup,
    workspaceBytes: result.workspaceBytes,
    resourceMetrics: result.resourceMetrics
  });
}

async function runSustainedLoad({ image }) {
  const startedAt = process.hrtime.bigint();
  const rounds = [];
  for (let round = 1; round <= 5; round++) {
    rounds.push(await runBoundedBatch({
      image,
      taskCount: 20,
      concurrency: 10,
      iterations: 25000,
      batchId: 'sustained-' + String(round).padStart(2, '0'),
      sampleResources: true
    }));
  }
  const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
  const tasks = rounds.reduce((total, round) => total + round.completed, 0);
  const failed = rounds.reduce((total, round) => total + round.failed, 0);
  const peakInFlight = Math.max(...rounds.map(round => round.peakInFlight));
  const measuredRounds = rounds.filter(round => round.resourceMetrics && round.resourceMetrics.status === 'measured');
  const resourceMetrics = Object.freeze({
    status: measuredRounds.length ? 'measured' : 'unavailable',
    measuredRounds: measuredRounds.length,
    measuredContainers: measuredRounds.reduce((total, round) => total + round.resourceMetrics.measuredContainers, 0),
    sampleCount: measuredRounds.reduce((total, round) => total + round.resourceMetrics.sampleCount, 0),
    peakCpuPercent: measuredRounds.length ? Math.max(...measuredRounds.map(round => round.resourceMetrics.peakCpuPercent)) : null,
    peakMemoryBytes: measuredRounds.length ? Math.max(...measuredRounds.map(round => round.resourceMetrics.peakMemoryBytes)) : null,
    memoryLimitBytes: measuredRounds.length ? Math.max(...measuredRounds.map(round => round.resourceMetrics.memoryLimitBytes)) : null,
    peakMemoryPercent: measuredRounds.length ? Math.max(...measuredRounds.map(round => round.resourceMetrics.peakMemoryPercent)) : null
  });
  if (tasks !== 100 || failed !== 0 || peakInFlight > 10 || measuredRounds.length !== rounds.length) {
    throw new Error('microsandbox_sustained_load_integrity_failed:tasks=' + tasks +
      ':failed=' + failed + ':peak=' + peakInFlight);
  }
  return Object.freeze({
    rounds: rounds.length,
    tasks,
    failed,
    concurrencyLimit: 10,
    peakInFlight,
    elapsedMs: Math.round(elapsedMs * 100) / 100,
    tasksPerSecond: Math.round((tasks / (elapsedMs / 1000)) * 100) / 100,
    resourceMetrics,
    batches: rounds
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
    const resourceProbe = await runResourceProbe({ sandbox, targetDir });
    const sustainedLoad = await runSustainedLoad({ image });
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
      scale,
      resourceProbe,
      sustainedLoad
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

module.exports = { runLiveSmoke, runBoundedBatch, runCancellationAcceptance, runResourceProbe, runSustainedLoad, percentile };
