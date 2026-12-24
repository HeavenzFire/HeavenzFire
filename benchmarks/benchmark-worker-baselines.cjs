'use strict';

const os = require('node:os');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { performance } = require('node:perf_hooks');
const {
  makeWorkload, executeBaseline, executeOptimized, compareOutputs
} = require('./zero-copy-engine.cjs');

const WORKER_SOURCE = [
  "const { parentPort, workerData } = require('node:worker_threads');",
  "const { executeBaseline } = require(workerData.enginePath);",
  "const result = executeBaseline(workerData.tasks, workerData.options);",
  "parentPort.postMessage(result.outputs);"
].join('\n');

function runWorkerChunk(tasks, options, enginePath) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: { tasks, options, enginePath }
    });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => {
      if (code !== 0) reject(new Error('worker exited with code ' + code));
    });
  });
}

async function executeWorkerBaseline(tasks, workerCount, options) {
  const count = Math.min(workerCount, tasks.length);
  const chunkSize = Math.ceil(tasks.length / count);
  const enginePath = path.join(__dirname, 'zero-copy-engine.cjs');
  const chunks = [];
  for (let i = 0; i < count; i++) {
    const chunk = tasks.slice(i * chunkSize, Math.min(tasks.length, (i + 1) * chunkSize));
    if (chunk.length) chunks.push(runWorkerChunk(chunk, options, enginePath));
  }
  const parts = await Promise.all(chunks);
  return parts.flat();
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] || 0;
}

async function measure(name, fn, expected, trials) {
  const times = [];
  for (let i = 0; i < trials; i++) {
    const start = performance.now();
    const outputs = await fn();
    const elapsed = performance.now() - start;
    if (!compareOutputs(expected, outputs)) throw new Error('semantic mismatch: ' + name);
    times.push(elapsed);
  }
  const medianMs = percentile(times, 0.5);
  return {
    medianBatchMs: medianMs,
    p95BatchMs: percentile(times, 0.95),
    tasksPerSecond: expected.length / (medianMs / 1000),
    trialsMs: times
  };
}

async function benchmarkCase(taskCount, uniqueDagInputs, rounds, trials, workerCounts) {
  const tasks = makeWorkload(taskCount, uniqueDagInputs);
  const revoked = new Set(Array.from({ length: 97 }, (_, i) => 'revoked-signature-' + i));
  const options = { rounds, revoked };
  const reference = executeBaseline(tasks, options).outputs;
  const results = {};

  executeBaseline(tasks, options);
  executeOptimized(tasks, options);
  for (const workers of workerCounts) await executeWorkerBaseline(tasks, workers, options);

  results.sequentialBaseline = await measure(
    'sequentialBaseline', () => executeBaseline(tasks, options).outputs, reference, trials);
  results.memoizedOptimized = await measure(
    'memoizedOptimized', () => executeOptimized(tasks, options).outputs, reference, trials);
  results.workerThreads = {};
  for (const workers of workerCounts) {
    results.workerThreads[String(workers)] = await measure(
      'workerThreads-' + workers,
      () => executeWorkerBaseline(tasks, workers, options),
      reference,
      trials
    );
  }

  for (const name of ['sequentialBaseline', 'memoizedOptimized']) {
    results[name].speedupVsSequential = results.sequentialBaseline.medianBatchMs / results[name].medianBatchMs;
  }
  for (const row of Object.values(results.workerThreads)) {
    row.speedupVsSequential = results.sequentialBaseline.medianBatchMs / row.medianBatchMs;
  }

  return { taskCount, uniqueDagInputs, rounds, semanticEquivalence: true, results };
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).reduce((out, value, index, all) => {
    if (value.startsWith('--')) out.push([value.slice(2), all[index + 1]]);
    return out;
  }, []));
  const taskCount = Number(args.tasks || 20000);
  const rounds = Number(args.rounds || 8);
  const trials = Number(args.trials || 3);
  const unique = (args['unique-dags'] || '20,2000,20000').split(',').map(Number);
  const workers = (args.workers || '1,2,4').split(',').map(Number);
  const results = [];
  for (const uniqueDagInputs of unique) {
    results.push(await benchmarkCase(taskCount, uniqueDagInputs, rounds, trials, workers));
  }
  process.stdout.write(JSON.stringify({
    benchmark: 'heavenzfire-worker-thread-baselines-v1',
    environment: {
      node: process.version, platform: process.platform,
      arch: process.arch, logicalCpus: os.cpus().length
    },
    config: { taskCount, rounds, trials, uniqueDagInputs: unique, workerCounts: workers },
    timing: 'Worker creation, task structured-clone transfer, execution, and result transfer are included.',
    results
  }, null, 2) + '\n');
}

main().catch(error => {
  process.stderr.write(error.stack + '\n');
  process.exitCode = 1;
});
