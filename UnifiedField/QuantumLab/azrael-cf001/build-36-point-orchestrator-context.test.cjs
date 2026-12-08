'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { run36PointRecursiveField } = require('./36-point-recursive-field.cjs');
const { runComparativeBenchmark } = require('./topology-comparison.cjs');
const { verify36PointReport, verifyBenchmarkReport, buildOrchestratorContext } = require('./build-36-point-orchestrator-context.cjs');
test('adapter verifies both reports and creates a bounded context packet', () => {
  const report = run36PointRecursiveField();
  const benchmark = runComparativeBenchmark({ trials: 3, warmups: 0 });
  assert.equal(verify36PointReport(report).reportSha256, report.reportSha256);
  assert.equal(verifyBenchmarkReport(benchmark).reportSha256, benchmark.reportSha256);
  const context = buildOrchestratorContext(report, benchmark);
  assert.ok(context.length <= 350);
  assert.match(context, /Same-solver baselines/);
  assert.match(context, /Synthetic only/);
});
test('adapter rejects modified point state', () => {
  const report = structuredClone(run36PointRecursiveField());
  report.state.points[0].scalar += 0.01;
  assert.throws(() => verify36PointReport(report), /state_hash_mismatch/);
});
test('adapter rejects modified benchmark metadata', () => {
  const benchmark = structuredClone(runComparativeBenchmark({ trials: 3, warmups: 0 }));
  benchmark.candidates[0].iterations += 1;
  assert.throws(() => verifyBenchmarkReport(benchmark), /benchmark_hash_mismatch/);
});
test('adapter rejects non-converged field reports', () => {
  const report = structuredClone(run36PointRecursiveField());
  report.iteration.converged = false;
  assert.throws(() => verify36PointReport(report), /not_converged/);
});
