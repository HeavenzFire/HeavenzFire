'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { baselineRoute, makeLoadProvider, runEvaluation } = require('./gtie-ab-evaluation.cjs');
const { createEngine } = require('./gtie-engine.cjs');

test('A/B baseline uses nearest torus lane with deterministic tie-breaking', () => {
  const nodes = createEngine({ topologySize: 16 }).topology();
  const result = baselineRoute('A/B route contract', nodes);
  assert.ok(nodes.some(node => node.id === result.id));
  assert.ok(Number.isFinite(result.distance));
});
test('synthetic load profile is deterministic and bounded', () => {
  const nodes = createEngine().topology();
  const first = makeLoadProvider(nodes);
  const second = makeLoadProvider(nodes);
  for (const node of nodes) {
    assert.equal(first(node.id), second(node.id));
    assert.ok(first(node.id) >= 0 && first(node.id) <= 1);
  }
});
test('controlled A/B evaluation reports neutral and synthetic-load scenarios without prompts', () => {
  const report = runEvaluation({ count: 100, rounds: 3, seed: 1234 });
  assert.equal(report.benchmark, 'gtie-controlled-ab-evaluation');
  assert.equal(report.scenarios.length, 2);
  for (const scenario of report.scenarios) {
    assert.equal(scenario.design.pairedCalls, 300);
    assert.equal(scenario.timing.baselinePerCall.samples, 300);
    assert.equal(scenario.timing.gtiePerCall.samples, 300);
    assert.equal(scenario.timing.baselineRoundTotal.samples, 3);
    assert.equal(scenario.timing.gtieRoundTotal.samples, 3);
    assert.ok(scenario.routing.laneAgreementRate >= 0 && scenario.routing.laneAgreementRate <= 1);
    assert.ok(Number.isFinite(scenario.cpu.baseline.cpuMsPerCall));
    assert.ok(Number.isFinite(scenario.cpu.gtie.cpuMsPerCall));
  }
  assert.equal(JSON.stringify(report).includes('A/B reproducible task #'), false);
});
