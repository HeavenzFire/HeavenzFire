'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SWARM_ROLES, runPhaseCoupling, propagateSignal, runTensorPhaseBraidSwarm } = require('./tensor-phase-braid-swarm.cjs');
const { composeUnifiedField } = require('./field-composition.cjs');

test('swarm defines exactly sixteen fixed logical roles', () => {
  assert.equal(SWARM_ROLES.length, 16);
  assert.equal(new Set(SWARM_ROLES).size, 16);
});

test('phase coupling is deterministic and bounded', () => {
  const field = composeUnifiedField();
  const a = runPhaseCoupling(field, { steps: 30, coupling: 0.1 });
  const b = runPhaseCoupling(field, { steps: 30, coupling: 0.1 });
  assert.deepEqual(a, b);
  assert.ok(a.orderParameter >= 0 && a.orderParameter <= 1);
  assert.ok(a.finalPhases.every(value => value >= 0 && value < 2 * Math.PI));
});

test('signal propagation remains finite and bounded', () => {
  const field = composeUnifiedField();
  const result = propagateSignal(field, { steps: 25, retention: 0.7 });
  assert.equal(result.finalSignal.length, 72);
  assert.ok(result.finalSignal.every(value => Number.isFinite(value) && value >= 0 && value <= 1));
  assert.equal(result.finalSignal[0] > 0, true);
});

test('finite swarm run completes all roles with no external actions', () => {
  const report = runTensorPhaseBraidSwarm();
  assert.equal(report.mode, 'FINITE_LOCAL_SIMULATION');
  assert.equal(report.topology.nodeCount, 72);
  assert.equal(report.swarm.logicalWorkers, 16);
  assert.equal(report.swarm.completed, 16);
  assert.equal(report.swarm.externalActions, 0);
  assert.equal(report.swarm.networkRequests, 0);
  assert.equal(report.resourcePolicy.inferenceCalls, 0);
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
});

test('options are clamped to finite safe ranges', () => {
  const field = composeUnifiedField();
  const phase = runPhaseCoupling(field, { steps: 9999, coupling: 9 });
  assert.equal(phase.steps, 200);
  assert.equal(phase.coupling, 0.5);
  const signal = propagateSignal(field, { steps: 999, retention: -2 });
  assert.equal(signal.steps, 100);
  assert.equal(signal.retention, 0);
});
