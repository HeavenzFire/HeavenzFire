'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { simulateResonantClocking, validateConfig } = require('./resonant-clocking-model.cjs');

test('Q=10 scenario reports the stated 84.29% assumption without claiming measurement', () => {
  const result = simulateResonantClocking();
  assert.equal(result.executionClass, 'ANALYTICAL_SCENARIO_NOT_HARDWARE_MEASUREMENT');
  assert.equal(result.workload.totalClockTransitions, 1_000_000_000);
  assert.ok(Math.abs(result.energy.modeledSavingsPercent - 84.29203673205103) < 1e-10);
  assert.equal(result.energy.measurementStatus, 'NOT_MEASURED');
  assert.equal(result.energy.measuredWholeSystemEnergyJ, null);
  assert.equal(result.energy.measuredClockTreeEnergyJ, null);
});

test('baseline uses C*V^2 per complete charge/discharge event', () => {
  const result = simulateResonantClocking({
    workers: 1, tasksPerWorker: 1, clockTransitionsPerTask: 1,
    gateCapacitanceF: 1e-15, supplyVoltageV: 1, resonatorQ: 10
  });
  assert.equal(result.energy.baselineClockEnergyJ, 1e-15);
  assert.ok(result.energy.modeledResonantLossJ > 0);
  assert.ok(result.energy.modeledResonantLossJ < result.energy.baselineClockEnergyJ);
});

test('clock transitions remain explicit inputs and are not inferred from agent tasks', () => {
  const result = simulateResonantClocking({ workers: 10, tasksPerWorker: 5, clockTransitionsPerTask: 0 });
  assert.equal(result.workload.totalClockTransitions, 0);
  assert.equal(result.energy.baselineClockEnergyJ, 0);
});

test('invalid Q and unsafe workload sizes are rejected', () => {
  assert.throws(() => validateConfig({ resonatorQ: 1 }), /greater_than_pi_over_2/);
  assert.throws(() => validateConfig({ workers: -1 }), /nonnegative_safe_integer/);
  assert.throws(() => validateConfig({ workers: Number.MAX_SAFE_INTEGER, tasksPerWorker: 2 }), /exceed_safe_integer/);
});

test('non-finite and non-positive electrical parameters are rejected', () => {
  assert.throws(() => validateConfig({ gateCapacitanceF: 0 }), /positive_and_finite/);
  assert.throws(() => validateConfig({ supplyVoltageV: Infinity }), /positive_and_finite/);
});
