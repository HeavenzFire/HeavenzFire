'use strict';

const { createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { runBounded } = require('../bounded-runner.cjs');
const { calculateCapacity, readSystemResources } = require('../capacity-governor.cjs');

function parseArgs(argv) {
  const values = { tasks: 64, rounds: 5, delayMs: 8, workers: [1, 2, 4, 8, 16, 32] };
  for (const arg of argv) {
    const match = arg.match(/^--(tasks|rounds|delay-ms|workers)=(.+)$/);
    if (!match) throw new Error('Unsupported argument: ' + arg);
    if (match[1] === 'workers') {
      values.workers = match[2].split(',').map(Number);
      if (!values.workers.length || values.workers.some(value => !Number.isInteger(value) || value < 1 || value > 32)) {
        throw new RangeError('--workers must be comma-separated integers from 1 to 32');
      }
      values.workers = [...new Set(values.workers)].sort((a, b) => a - b);
    } else {
      const key = match[1] === 'delay-ms' ? 'delayMs' : match[1];
      const value = Number(match[2]);
      const max = key === 'tasks' ? 4096 : key === 'rounds' ? 30 : 1000;
      if (!Number.isInteger(value) || value < 1 || value > max) {
        throw new RangeError('--' + match[1] + ' must be an integer between 1 and ' + max);
      }
      values[key] = value;
    }
  }
  return values;
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
}

async function runBenchmark(options = {}) {
  const tasks = options.tasks ?? 64;
  const rounds = options.rounds ?? 5;
  const delayMs = options.delayMs ?? 8;
  const workers = options.workers || [1, 2, 4, 8, 16, 32];
  const hostResources = readSystemResources();
  const fixtureResources = {
    cpuCount: 64,
    availableMemoryBytes: 64 * 1024 * 1024 * 1024,
    totalMemoryBytes: 64 * 1024 * 1024 * 1024,
    cpuLoad1m: null,
    platform: 'synthetic-capacity-fixture'
  };
  const results = [];

  for (const concurrency of workers) {
    const plan = calculateCapacity({
      resources: fixtureResources,
      requestedWorkers: concurrency,
      maxWorkers: 32,
      backendSlots: concurrency,
      reserveMemoryBytes: 0,
      memoryPerWorkerBytes: 1,
      workloadClass: 'io'
    });
    if (plan.effectiveWorkers !== concurrency) throw new Error('synthetic benchmark capacity fixture did not grant requested concurrency');
    const wallTimesMs = [];
    const throughputs = [];
    let peakActive = 0;
    let heapDeltaBytes = 0;

    for (let round = 0; round < rounds + 1; round += 1) {
      let active = 0;
      let roundPeak = 0;
      const beforeHeap = process.memoryUsage().heapUsed;
      const started = performance.now();
      await runBounded(Array.from({ length: tasks }, (_, index) => index), concurrency, async index => {
        active += 1;
        roundPeak = Math.max(roundPeak, active);
        try {
          await new Promise(resolve => setTimeout(resolve, delayMs));
          createHash('sha256').update('capacity-benchmark:' + round + ':' + index).digest('hex');
          return index;
        } finally {
          active -= 1;
        }
      });
      const elapsed = performance.now() - started;
      const delta = process.memoryUsage().heapUsed - beforeHeap;
      if (round > 0) {
        wallTimesMs.push(elapsed);
        throughputs.push(tasks / (elapsed / 1000));
        heapDeltaBytes += delta;
      }
      peakActive = Math.max(peakActive, roundPeak);
    }

    results.push({
      requestedWorkers: concurrency,
      effectiveWorkers: plan.effectiveWorkers,
      tasksPerRound: tasks,
      measuredRounds: rounds,
      medianWallMs: Number(percentile(wallTimesMs, 0.5).toFixed(3)),
      p95WallMs: Number(percentile(wallTimesMs, 0.95).toFixed(3)),
      medianTasksPerSecond: Number(percentile(throughputs, 0.5).toFixed(2)),
      peakActiveWorkers: peakActive,
      meanHeapDeltaBytes: Math.round(heapDeltaBytes / rounds)
    });
  }

  return {
    schema: 'heavenzfire.capacity-benchmark.v1',
    generatedAt: new Date().toISOString(),
    workload: 'synthetic asynchronous delay plus per-task SHA-256',
    workloadIsProviderInference: false,
    hostResources,
    capacityFixture: 'synthetic; 64 CPU slots and 64 GiB memory',
    tasksPerRound: tasks,
    measuredRounds: rounds,
    delayMs,
    results
  };
}

if (require.main === module) {
  try {
    const options = parseArgs(process.argv.slice(2));
    runBenchmark(options).then(result => {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    }).catch(error => {
      process.stderr.write((error.stack || error.message) + '\n');
      process.exitCode = 1;
    });
  } catch (error) {
    process.stderr.write((error.stack || error.message) + '\n');
    process.exitCode = 1;
  }
}

module.exports = { parseArgs, percentile, runBenchmark };
