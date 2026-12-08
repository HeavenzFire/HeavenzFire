'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runTenSeedBenchmark } = require('./multiphase-dimension-folding-robustness.cjs');

test('ten-seed benchmark is finite, bounded and reports every seed', () => {
  const report = runTenSeedBenchmark();
  assert.equal(report.runs.length, 10);
  assert.equal(report.aggregate.totalRuns, 10);
  assert.equal(report.protocol.trainSamples, 54);
  assert.equal(report.protocol.heldOutSamples, 18);
  assert.ok(Number.isFinite(report.aggregate.validationMse.mean));
  assert.ok(Number.isFinite(report.aggregate.validationMse.standardDeviation));
  assert.ok(report.runs.every(run => Number.isFinite(run.validationMse)));
  assert.equal(report.boundaries.networkAccess, false);
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
});
test('benchmark is reproducible for fixed seeds and protocol', () => {
  const a = runTenSeedBenchmark();
  const b = runTenSeedBenchmark();
  assert.deepEqual(a.runs, b.runs);
  assert.deepEqual(a.aggregate, b.aggregate);
});
