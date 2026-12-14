'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const e = require('./energy-harvesting.cjs');

test('Carnot limit is zero without a positive temperature gradient', () => {
  assert.equal(e.carnotLimit({ hotKelvin: 300, coldKelvin: 300 }), 0);
  assert.equal(e.carnotLimit({ hotKelvin: 290, coldKelvin: 300 }), 0);
  assert.throws(() => e.carnotLimit({ hotKelvin: 0, coldKelvin: 280 }), /absolute zero/);
});
test('thermoelectric estimate never exceeds Carnot ceiling', () => {
  const r = e.estimateThermoelectric({ heatInputW: 10, hotKelvin: 350, coldKelvin: 300, conversionFractionOfCarnot: 0.2 });
  assert.ok(r.estimatedUsableElectricalW <= r.theoreticalCarnotCeilingW);
  assert.ok(r.estimatedUsableElectricalW < 10);
  assert.equal(r.assumptionsRequiredForValidation, true);
});
test('solar harvest includes shading, MPPT and DC conversion losses', () => {
  const clear = e.estimateSolar({ irradianceWm2: 1000, areaM2: 1, panelEfficiency: 0.2 });
  const shaded = e.estimateSolar({ irradianceWm2: 1000, areaM2: 1, panelEfficiency: 0.2, shadingFraction: 0.5 });
  assert.ok(clear.usableW > shaded.usableW);
  assert.ok(clear.usableW < 200);
  assert.ok(clear.conversionLossW > 0);
});
test('RF dBm conversion and rectifier/storage losses are explicit', () => {
  assert.equal(e.dbmToMilliwatts(0), 1);
  const r = e.estimateRf({ receivedDbm: -20, rectifierEfficiency: 0.5, storageEfficiency: 0.8 });
  assert.ok(Math.abs(r.storedW - 0.000004) < 1e-12);
  assert.match(r.warning, /site-/);
});
test('battery budget protects reserve and reports sleep autonomy', () => {
  const r = e.estimateBatteryBudget({ capacityWh: 100, stateOfCharge: 0.8, reserveFraction: 0.2, loadW: 5, harvestW: 1, sleepLoadW: 0.2 });
  assert.equal(r.availableWh, 60);
  assert.ok(r.sleepRuntimeHours > r.runtimeHours);
  assert.equal(r.energyNeutralAtCurrentLoad, false);
});
test('power modes shed loads at reserve and critical thresholds', () => {
  assert.equal(e.choosePowerMode({ stateOfCharge: 0.05, essentialLoadW: 1, normalLoadW: 5, sleepLoadW: 0.1 }).mode, 'critical-sleep');
  assert.equal(e.choosePowerMode({ stateOfCharge: 0.15, essentialLoadW: 1, normalLoadW: 5, sleepLoadW: 0.1 }).mode, 'essential-only');
  assert.equal(e.choosePowerMode({ stateOfCharge: 0.9, harvestW: 5, essentialLoadW: 1, normalLoadW: 5, sleepLoadW: 0.1 }).mode, 'harvest-supported');
});
test('meter deltas reject reset/decreasing counters', () => {
  const r = e.meterDelta({ previous: { harvestedWh: 2, consumedWh: 1 }, current: { harvestedWh: 5, consumedWh: 3 } });
  assert.equal(r.netHarvestWh, 1);
  assert.throws(() => e.meterDelta({ previous: { harvestedWh: 5 }, current: { harvestedWh: 4 } }), /monotonic/);
});
test('invalid efficiencies and negative power are rejected', () => {
  assert.throws(() => e.estimateSolar({ irradianceWm2: -1, areaM2: 1, panelEfficiency: 0.2 }), />= 0/);
  assert.throws(() => e.estimateRf({ receivedDbm: -30, rectifierEfficiency: 1.2 }), /between 0 and 1/);
});
