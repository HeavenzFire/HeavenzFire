'use strict';

const { performance } = require('node:perf_hooks');
const { createLogicalClock, createDeterministicScheduler } = require('./deterministic-runtime.cjs');

function run(workerCount, taskCount = 10000, seed = 20261213) {
  const clock = createLogicalClock(0);
  const scheduler = createDeterministicScheduler({ runId: 'bench-' + workerCount, seed, clock, leaseTicks: 100 });
  const start = performance.now();
  for (let i = 0; i < workerCount; i++) scheduler.registerWorker('w-' + String(i).padStart(4, '0'));
  for (let i = 0; i < taskCount; i++) scheduler.enqueueTask({ taskId: 't-' + String(i).padStart(6, '0'), priority: i % 17 });
  let completed = 0;
  while (completed < taskCount) {
    let progress = false;
    for (let i = 0; i < workerCount; i++) {
      const workerId = 'w-' + String(i).padStart(4, '0');
      const lease = scheduler.claim(workerId);
      if (lease) { scheduler.complete(workerId, lease.taskId); completed++; progress = true; }
    }
    if (!progress) throw new Error('benchmark_scheduler_stalled');
  }
  const elapsedMs = performance.now() - start;
  const trace = scheduler.trace();
  return {
    schema: 'heavenzfire.orchestrator-benchmark.v1',
    rngAlgorithm: scheduler.rngAlgorithm,
    seed, workerCount, taskCount, completed,
    eventCount: JSON.parse(trace).events.length,
    traceBytes: Buffer.byteLength(trace),
    traceSha256: require('node:crypto').createHash('sha256').update(trace).digest('hex'),
    elapsedMs: Number(elapsedMs.toFixed(3)),
    tasksPerSecond: Number((taskCount / (elapsedMs / 1000)).toFixed(2)),
    interpretation: 'In-process deterministic scheduler microbenchmark; excludes model inference, network, disk persistence, and cross-host coordination.'
  };
}

if (require.main === module) {
  process.stdout.write(JSON.stringify({ schema: 'heavenzfire.orchestrator-benchmark-suite.v1', results: [run(10), run(100)] }, null, 2) + '\n');
}
module.exports = { run };
