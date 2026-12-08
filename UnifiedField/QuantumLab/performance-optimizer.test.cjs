'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyMemory, cpuPercent, percentile, analyzeWindow, recommend } = require('./performance-optimizer.cjs');

const GiB = 1024 ** 3;

test('critical and high memory pressure cap concurrency at one', () => {
  assert.equal(classifyMemory(0.4 * GiB, 16 * GiB).recommendedConcurrencyCap, 1);
  assert.equal(classifyMemory(0.8 * GiB, 16 * GiB).pauseNonessentialWork, true);
  assert.equal(classifyMemory(1.5 * GiB, 16 * GiB).pressure, 'elevated');
});

test('normal memory band permits only the configured conservative cap', () => {
  const result = classifyMemory(4 * GiB, 16 * GiB);
  assert.equal(result.pressure, 'normal');
  assert.equal(result.recommendedConcurrencyCap, 2);
});

test('CPU utilization is calculated from interval deltas', () => {
  const before = [{ idle: 80, total: 100 }];
  const after = [{ idle: 90, total: 150 }];
  assert.equal(cpuPercent(before, after), 80);
});

test('percentile ignores non-numeric values and computes nearest-rank', () => {
  assert.equal(percentile([10, 20, 30, null], 0.95), 30);
  assert.equal(percentile([], 0.95), null);
});

test('window analysis reports p95 and failed probe rate', () => {
  const stats = analyzeWindow([
    { orchestrator: { ok: true, latencyMs: 20 } },
    { orchestrator: { ok: false, latencyMs: 40 } },
    { orchestrator: { ok: true, latencyMs: 30 } }
  ]);
  assert.equal(stats.orchestratorP95Ms, 40);
  assert.equal(stats.orchestratorErrorRate, 1 / 3);
});

test('recommendations throttle under memory pressure and never apply changes', () => {
  const sample = { memory: { pressure: 'critical' } };
  const actions = recommend(sample, { sampleCount: 5, orchestratorErrorRate: 0, orchestratorP95Ms: 20 });
  assert.equal(actions[0].targetConcurrency, 1);
  assert.equal(actions[1].action, 'pause_refinement');
});

test('health probes reject non-loopback URLs', async () => {
  const { getLoopbackHealth } = require('./performance-optimizer.cjs');
  const result = await getLoopbackHealth('http://example.com/health');
  assert.equal(result.error, 'non_loopback_endpoint_rejected');
});
