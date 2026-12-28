'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  percentile, parseArgs, runOnce, benchmark
} = require('./worker-lease-registry-benchmark.cjs');

test('benchmark argument parsing enforces bounded workloads', () => {
  assert.deepEqual(parseArgs(['--sizes', '2,5', '--workers', '2', '--trials', '3']), {
    sizes: [2, 5], workers: 2, trials: 3
  });
  assert.throws(() => parseArgs(['--sizes', '0']), /sizes_must_be_1_to_1000/);
  assert.throws(() => parseArgs(['--workers', '65']), /workers_must_be_1_to_64/);
  assert.throws(() => parseArgs(['--trials', '21']), /trials_must_be_1_to_20/);
});

test('percentile is stable for empty, singleton, and ordered samples', () => {
  assert.equal(percentile([], 0.95), 0);
  assert.equal(percentile([7], 0.5), 7);
  assert.equal(percentile([9, 1, 5, 3], 0.5), 3);
  assert.equal(percentile([9, 1, 5, 3], 0.95), 9);
});

test('registry benchmark completes and verifies every synthetic task', () => {
  const result = runOnce(4, 2);
  assert.equal(result.completed, 4);
  assert.equal(result.eventCount, 14);
  assert.ok(result.journalBytes > 0);
  assert.ok(result.totalMs >= result.enqueueMs);
  assert.ok(result.totalMs >= result.leaseLifecycleMs);
  assert.ok(result.totalTasksPerSecond > 0);
});

test('benchmark reports repeatable trial summaries without claiming an SLA', () => {
  const result = benchmark(2, 1, 2);
  assert.equal(result.taskCount, 2);
  assert.equal(result.trials, 2);
  assert.equal(result.eventCount, 7);
  assert.equal(result.samples.length, 2);
  assert.ok(result.summaries.totalMs.median >= 0);
  assert.ok(result.summaries.totalMs.p95 >= result.summaries.totalMs.median);
});
