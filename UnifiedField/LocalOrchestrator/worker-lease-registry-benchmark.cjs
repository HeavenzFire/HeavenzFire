'use strict';

// Reproducible end-to-end scaling benchmark for the durable worker lease registry.
// Run from the repository root:
//   node UnifiedField/LocalOrchestrator/worker-lease-registry-benchmark.cjs
// Optional:
//   --sizes 25,50,100 --workers 4 --trials 3
//
// Measures include JSONL replay, projection, lock acquisition, append+fsync,
// task selection, and lease lifecycle. They are not isolated CPU-kernel timings.
// No production data, credentials, network calls, or persistent files are used.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { createHash } = require('node:crypto');
const { createWorkerLeaseRegistry } = require('./worker-lease-registry.cjs');

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] || 0;
}

function median(values) {
  return percentile(values, 0.5);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const value = argv[i + 1];
    if (value && !value.startsWith('--')) {
      args[key] = value;
      i++;
    }
  }
  const sizes = (args.sizes || '25,50,100').split(',').map(Number);
  const workers = Number(args.workers || 4);
  const trials = Number(args.trials || 3);
  if (!sizes.length || sizes.some(n => !Number.isSafeInteger(n) || n < 1 || n > 1000)) {
    throw new RangeError('sizes_must_be_1_to_1000');
  }
  if (!Number.isSafeInteger(workers) || workers < 1 || workers > 64) {
    throw new RangeError('workers_must_be_1_to_64');
  }
  if (!Number.isSafeInteger(trials) || trials < 1 || trials > 20) {
    throw new RangeError('trials_must_be_1_to_20');
  }
  return { sizes, workers, trials };
}

function runOnce(taskCount, workerCount) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-lease-perf-'));
  const eventLogPath = path.join(directory, 'events.jsonl');
  const registry = createWorkerLeaseRegistry({
    eventLogPath,
    leaseMs: 30000,
    workerStaleMs: 90000
  });
  const workers = Array.from({ length: workerCount }, (_, i) => 'perf-worker-' + String(i).padStart(3, '0'));
  const started = performance.now();
  let enqueueMs = 0;
  let lifecycleMs = 0;
  let completed = 0;

  try {
    for (const workerId of workers) {
      registry.registerWorker({ workerId, role: 'benchmark', backend: 'local', capabilities: ['benchmark'] });
    }

    let phase = performance.now();
    for (let i = 0; i < taskCount; i++) {
      registry.enqueueTask({
        taskId: 'perf-task-' + String(i).padStart(6, '0'),
        goal: 'Synthetic registry performance workload ' + i,
        requiredCapabilities: ['benchmark'],
        priority: i % 7
      });
    }
    enqueueMs = performance.now() - phase;

    phase = performance.now();
    while (completed < taskCount) {
      let progress = false;
      for (const workerId of workers) {
        const claim = registry.claimTask({ workerId });
        if (!claim.task) continue;
        const outputSha256 = createHash('sha256').update(claim.task.taskId).digest('hex');
        registry.completeTask({
          workerId,
          taskId: claim.task.taskId,
          leaseToken: claim.leaseToken,
          fenceGeneration: claim.task.fenceGeneration,
          outputSha256
        });
        completed++;
        progress = true;
      }
      if (!progress) throw new Error('benchmark_registry_stalled');
    }
    lifecycleMs = performance.now() - phase;

    const verified = registry.verify();
    if (!verified.ok || verified.taskCount !== taskCount || verified.workerCount !== workerCount) {
      throw new Error('benchmark_registry_verification_failed');
    }
    const bytes = fs.statSync(eventLogPath).size;
    const totalMs = performance.now() - started;
    return {
      taskCount,
      workerCount,
      completed,
      eventCount: verified.eventCount,
      journalBytes: bytes,
      enqueueMs: Number(enqueueMs.toFixed(3)),
      leaseLifecycleMs: Number(lifecycleMs.toFixed(3)),
      totalMs: Number(totalMs.toFixed(3)),
      enqueueTasksPerSecond: Number((taskCount / (enqueueMs / 1000)).toFixed(2)),
      lifecycleTasksPerSecond: Number((taskCount / (lifecycleMs / 1000)).toFixed(2)),
      totalTasksPerSecond: Number((taskCount / (totalMs / 1000)).toFixed(2))
    };
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function benchmark(taskCount, workerCount, trials) {
  const samples = Array.from({ length: trials }, () => runOnce(taskCount, workerCount));
  const fields = ['enqueueMs', 'leaseLifecycleMs', 'totalMs', 'enqueueTasksPerSecond', 'lifecycleTasksPerSecond', 'totalTasksPerSecond'];
  const summary = {};
  for (const field of fields) {
    const values = samples.map(sample => sample[field]);
    summary[field] = {
      median: Number(median(values).toFixed(3)),
      p95: Number(percentile(values, 0.95).toFixed(3))
    };
  }
  return {
    taskCount,
    workerCount,
    trials,
    eventCount: samples[0].eventCount,
    journalBytes: samples[0].journalBytes,
    summaries: summary,
    samples
  };
}

function main() {
  const config = parseArgs(process.argv.slice(2));
  const results = config.sizes.map(size => benchmark(size, config.workers, config.trials));
  process.stdout.write(JSON.stringify({
    schema: 'heavenzfire.worker-lease-registry-benchmark.v1',
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      logicalCpus: os.cpus().length
    },
    config,
    measurement: 'End-to-end local filesystem registry workload; includes journal replay, projection, locking, append+fsync, task selection, and completion.',
    interpretation: 'Compare only on the same host, Node version, filesystem, and configuration. Results are diagnostic, not an SLA or a cross-host throughput claim.',
    results
  }, null, 2) + '\n');
}

if (require.main === module) {
  try { main(); }
  catch (error) {
    process.stderr.write(String(error && error.stack || error) + '\n');
    process.exitCode = 1;
  }
}

module.exports = { percentile, parseArgs, runOnce, benchmark };
