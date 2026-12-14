'use strict';

// Pure, offline-first energy-harvesting calculations. No I/O, clocks, or network access.
// All powers are watts unless explicitly named; energy is watt-hours.

const EPSILON = 1e-12;
function finite(name, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(name + ' must be a finite number');
  return value;
}
function nonNegative(name, value) {
  finite(name, value);
  if (value < 0) throw new RangeError(name + ' must be >= 0');
  return value;
}
function fraction(name, value) {
  finite(name, value);
  if (value < 0 || value > 1) throw new RangeError(name + ' must be between 0 and 1');
  return value;
}
function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }

// Kelvin temperatures are required: Celsius values produce incorrect Carnot ratios.
function carnotLimit({ hotKelvin, coldKelvin }) {
  nonNegative('hotKelvin', hotKelvin); nonNegative('coldKelvin', coldKelvin);
  if (coldKelvin <= 0 || hotKelvin <= 0) throw new RangeError('temperatures must be above absolute zero');
  if (hotKelvin <= coldKelvin) return 0;
  return 1 - coldKelvin / hotKelvin;
}
function estimateThermoelectric({ heatInputW, hotKelvin, coldKelvin, conversionFractionOfCarnot = 0.1, electricalEfficiency = 0.9 }) {
  nonNegative('heatInputW', heatInputW);
  const carnot = carnotLimit({ hotKelvin, coldKelvin });
  const conversion = fraction('conversionFractionOfCarnot', conversionFractionOfCarnot);
  const electrical = fraction('electricalEfficiency', electricalEfficiency);
  const grossLimitW = heatInputW * carnot;
  const grossElectricalW = grossLimitW * conversion;
  const usableW = grossElectricalW * electrical;
  return {
    heatInputW, carnotEfficiencyLimit: carnot,
    assumedThermoelectricFractionOfCarnot: conversion,
    assumedElectricalEfficiency: electrical,
    theoreticalCarnotCeilingW: grossLimitW,
    estimatedGrossElectricalW: grossElectricalW,
    estimatedUsableElectricalW: usableW,
    rejectedHeatAtLeastW: heatInputW - grossLimitW,
    assumptionsRequiredForValidation: true
  };
}

// Solar input is irradiance x panel area x rated conversion efficiency.
// MPPT/DC conversion losses are modeled separately, not hidden in panel efficiency.
function estimateSolar({ irradianceWm2, areaM2, panelEfficiency, mpptEfficiency = 0.95, dcEfficiency = 0.92, shadingFraction = 0 }) {
  nonNegative('irradianceWm2', irradianceWm2); nonNegative('areaM2', areaM2);
  const panel = fraction('panelEfficiency', panelEfficiency);
  const mppt = fraction('mpptEfficiency', mpptEfficiency);
  const dc = fraction('dcEfficiency', dcEfficiency);
  const shade = fraction('shadingFraction', shadingFraction);
  const incidentW = irradianceWm2 * areaM2 * (1 - shade);
  const panelDcW = incidentW * panel;
  const usableW = panelDcW * mppt * dc;
  return { incidentW, panelDcW, mpptEfficiency: mppt, dcEfficiency: dc, shadingFraction: shade,
    conversionLossW: panelDcW - usableW, usableW };
}

// RF power at the antenna port from dBm; ambient RF harvesting is commonly microwatts
// or less at useful distances. Rectifier and storage losses are explicit.
function dbmToMilliwatts(dbm) {
  finite('dbm', dbm);
  return Math.pow(10, dbm / 10);
}
function estimateRf({ receivedDbm, rectifierEfficiency, storageEfficiency = 0.85 }) {
  finite('receivedDbm', receivedDbm);
  const rectifier = fraction('rectifierEfficiency', rectifierEfficiency);
  const storage = fraction('storageEfficiency', storageEfficiency);
  const receivedMw = dbmToMilliwatts(receivedDbm);
  const dcMw = receivedMw * rectifier;
  const storedMw = dcMw * storage;
  return { receivedDbm, receivedMw, rectifierEfficiency: rectifier,
    storageEfficiency: storage, rectifiedMw: dcMw, storedMw,
    storedW: storedMw / 1000,
    warning: 'Ambient RF yield is site-, frequency-, antenna-, and duty-cycle-dependent; measure before sizing loads.' };
}

function energyWh(powerW, durationHours) {
  nonNegative('powerW', powerW); nonNegative('durationHours', durationHours);
  return powerW * durationHours;
}
function estimateBatteryBudget({ capacityWh, stateOfCharge = 1, reserveFraction = 0.2, chargeEfficiency = 0.95, loadW, harvestW = 0, sleepLoadW = 0 }) {
  nonNegative('capacityWh', capacityWh); nonNegative('loadW', loadW);
  nonNegative('harvestW', harvestW); nonNegative('sleepLoadW', sleepLoadW);
  const soc = fraction('stateOfCharge', stateOfCharge);
  const reserve = fraction('reserveFraction', reserveFraction);
  const charge = fraction('chargeEfficiency', chargeEfficiency);
  const availableWh = capacityWh * Math.max(0, soc - reserve);
  const netLoadW = Math.max(0, loadW - harvestW * charge);
  const sleepNetLoadW = Math.max(0, sleepLoadW - harvestW * charge);
  return {
    availableWh, netLoadW, sleepNetLoadW,
    runtimeHours: netLoadW <= EPSILON ? null : availableWh / netLoadW,
    sleepRuntimeHours: sleepNetLoadW <= EPSILON ? null : availableWh / sleepNetLoadW,
    energyNeutralAtCurrentLoad: harvestW * charge >= loadW,
    sleepEnergyNeutral: harvestW * charge >= sleepLoadW,
    reserveFraction: reserve
  };
}

// Deterministic policy output. Callers must apply the selected mode; this module does not
// toggle hardware or assume a battery chemistry's BMS limits.
function choosePowerMode({ stateOfCharge, reserveFraction = 0.2, criticalFraction = 0.1, harvestW = 0, essentialLoadW, normalLoadW, sleepLoadW }) {
  const soc = fraction('stateOfCharge', stateOfCharge);
  const reserve = fraction('reserveFraction', reserveFraction);
  const critical = fraction('criticalFraction', criticalFraction);
  nonNegative('harvestW', harvestW); nonNegative('essentialLoadW', essentialLoadW);
  nonNegative('normalLoadW', normalLoadW); nonNegative('sleepLoadW', sleepLoadW);
  if (critical > reserve) throw new RangeError('criticalFraction must be <= reserveFraction');
  if (soc <= critical) return { mode: 'critical-sleep', permittedLoadW: sleepLoadW, shedNonessential: true };
  if (soc <= reserve && harvestW < essentialLoadW) return { mode: 'essential-only', permittedLoadW: essentialLoadW, shedNonessential: true };
  if (harvestW >= normalLoadW) return { mode: 'harvest-supported', permittedLoadW: normalLoadW, shedNonessential: false };
  return { mode: 'balanced', permittedLoadW: Math.max(essentialLoadW, Math.min(normalLoadW, harvestW)), shedNonessential: false };
}

// Append-only by convention: caller owns persistence. Input readings are explicit snapshots;
// no implicit timestamp, identity, location, or upload is generated.
function meterDelta({ previous = {}, current = {} }) {
  const keys = ['harvestedWh', 'consumedWh', 'storedWh', 'exportedWh'];
  const delta = {};
  for (const key of keys) {
    const before = nonNegative('previous.' + key, previous[key] ?? 0);
    const after = nonNegative('current.' + key, current[key] ?? 0);
    if (after < before) throw new RangeError(key + ' counters must be monotonic');
    delta[key] = after - before;
  }
  delta.netHarvestWh = delta.harvestedWh - delta.consumedWh;
  delta.storageBalanceWh = delta.storedWh - (previous.storedWh ?? 0);
  return delta;
}

module.exports = { carnotLimit, estimateThermoelectric, estimateSolar, dbmToMilliwatts,
  estimateRf, energyWh, estimateBatteryBudget, choosePowerMode, meterDelta };
