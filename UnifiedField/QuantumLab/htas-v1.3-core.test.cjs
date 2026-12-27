'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {
  EVIDENCE_DIMENSIONS,
  GEOMETRY_SPACE,
  normalizeEvidence10D,
  sphericalGeodesicS9,
  evaluate10DVeto,
  evaluateAdmission,
  readHardwareTelemetry,
  computeThermalPacing,
  energyPerVerified
} = require('./htas-v1.3-core.cjs');

const CLEAN = [0.92, 0.91, 0.90, 0.95, 0.93, 0.88, 0.92, 0.90, 0.94, 0.91];
const NOVEL_BAD = [0.92, 0.91, 0.90, 0.05, 0.08, 0.10, 0.05, 0.10, 0.10, 0.05];

function mockFs(files, directories) {
  return {
    existsSync(file) { return Object.hasOwn(files, file); },
    readFileSync(file) {
      if (!Object.hasOwn(files, file)) throw new Error('missing:' + file);
      return String(files[file]);
    },
    readdirSync(dir) {
      const entries = directories[dir];
      if (!entries) throw new Error('missing directory:' + dir);
      return entries.map(name => ({ name, isDirectory: () => true }));
    }
  };
}

test('10 evidence coordinates map to S9 in R10', () => {
  assert.equal(EVIDENCE_DIMENSIONS, 10);
  assert.equal(GEOMETRY_SPACE, 'S9 in R10');
  const result = normalizeEvidence10D(CLEAN);
  assert.equal(result.unitVector.length, 10);
  assert.ok(Math.abs(Math.hypot(...result.unitVector) - 1) < 1e-12);
});

test('rejects wrong evidence dimensionality', () => {
  assert.throws(() => normalizeEvidence10D(CLEAN.slice(1)), /exactly_10/);
  assert.throws(() => normalizeEvidence10D([...CLEAN, 0.5]), /exactly_10/);
});

test('rejects non-finite and out-of-range evidence coordinates', () => {
  assert.throws(() => normalizeEvidence10D([NaN, ...CLEAN.slice(1)]), /finite_numbers/);
  assert.throws(() => normalizeEvidence10D([-0.1, ...CLEAN.slice(1)]), /in_\[0,1\]/);
  assert.throws(() => normalizeEvidence10D([1.1, ...CLEAN.slice(1)]), /in_\[0,1\]/);
});

test('zero-magnitude evidence is rejected instead of normalized', () => {
  assert.throws(() => normalizeEvidence10D(Array(10).fill(0)), /magnitude_must_be_positive/);
});

test('geodesic distance is zero for identical directions', () => {
  assert.ok(sphericalGeodesicS9(CLEAN, CLEAN) < 1e-12);
});

test('geodesic distance is pi for antipodal directions and pi/2 for orthogonal directions', () => {
  const axis = [1,0,0,0,0,0,0,0,0,0];
  const opposite = [-1,0,0,0,0,0,0,0,0,0];
  const orthogonal = [0,1,0,0,0,0,0,0,0,0];
  assert.ok(Math.abs(sphericalGeodesicS9(axis, opposite) - Math.PI) < 1e-12);
  assert.ok(Math.abs(sphericalGeodesicS9(axis, orthogonal) - Math.PI / 2) < 1e-12);
});

test('novel-bad ten-dimensional evidence is vetoed', () => {
  const result = evaluate10DVeto(NOVEL_BAD);
  assert.equal(result.decision, -1);
  assert.equal(result.veto, true);
});

test('clean ten-dimensional evidence does not itself grant admission', () => {
  const result = evaluate10DVeto(CLEAN);
  assert.equal(result.veto, false);
  assert.equal(result.decision, 0);
  assert.equal(result.reason, 'geometry_no_veto_policy_still_required');
});

test('policy DENY remains authoritative even when geometry has no veto', () => {
  const geometry = evaluate10DVeto(CLEAN);
  assert.deepEqual(evaluateAdmission(-1, geometry), {
    decision: -1, label: 'DENY', reason: 'policy_veto'
  });
});

test('policy ABSTAIN cannot be promoted by clean geometry', () => {
  const geometry = evaluate10DVeto(CLEAN);
  assert.deepEqual(evaluateAdmission(0, geometry), {
    decision: 0, label: 'ABSTAIN', reason: 'policy_abstain'
  });
});

test('geometry veto can only downgrade a policy ALLOW', () => {
  assert.equal(evaluateAdmission(1, evaluate10DVeto(NOVEL_BAD)).decision, -1);
  assert.equal(evaluateAdmission(1, evaluate10DVeto(CLEAN)).decision, 1);
  assert.equal(evaluateAdmission(1, null).decision, 0);
});

test('Windows telemetry is NOT_MEASURED and never fabricates energy or temperature', () => {
  const result = readHardwareTelemetry({ platform: 'win32' });
  assert.equal(result.status, 'NOT_MEASURED');
  assert.equal(result.energy.measured, false);
  assert.equal(result.energy.energyUj, null);
  assert.equal(result.thermal.measured, false);
  assert.equal(result.thermal.maxTempC, null);
});

test('Linux telemetry reads real-shaped RAPL and thermal sysfs counters', () => {
  const root = '/fixture';
  const files = {
    [path.join(root, 'power', 'intel-rapl:0', 'energy_uj')]: '1200000',
    [path.join(root, 'power', 'intel-rapl:0', 'max_energy_range_uj')]: '10000000',
    [path.join(root, 'thermal', 'thermal_zone0', 'temp')]: '61500',
    [path.join(root, 'thermal', 'thermal_zone0', 'type')]: 'x86_pkg_temp'
  };
  const directories = {
    [path.join(root, 'power')]: ['intel-rapl:0'],
    [path.join(root, 'thermal')]: ['thermal_zone0']
  };
  const result = readHardwareTelemetry({
    platform: 'linux',
    powercapRoot: path.join(root, 'power'),
    thermalRoot: path.join(root, 'thermal'),
    fsImpl: mockFs(files, directories)
  });
  assert.equal(result.status, 'MEASURED');
  assert.equal(result.energy.energyUj, 1200000);
  assert.equal(result.energy.maxEnergyRangeUj, 10000000);
  assert.equal(result.thermal.maxTempC, 61.5);
});

test('missing RAPL or thermal sources are explicitly NOT_MEASURED', () => {
  const result = readHardwareTelemetry({
    platform: 'linux',
    powercapRoot: '/missing-power',
    thermalRoot: '/missing-thermal',
    fsImpl: mockFs({}, {})
  });
  assert.equal(result.status, 'NOT_MEASURED');
  assert.equal(result.energy.measured, false);
  assert.equal(result.thermal.measured, false);
});

test('thermal pacing does not invent values or throttle when sensors are unavailable', () => {
  const result = computeThermalPacing({
    temperatureC: null, ambientC: 25, maxTempC: 85,
    inFlight: 20, cap: 32, telemetryMeasured: false
  });
  assert.equal(result.status, 'NOT_MEASURED');
  assert.equal(result.effectiveCap, 32);
  assert.equal(result.shouldQueue, false);
  assert.equal(result.measuredFrequencyGhz, null);
  assert.equal(result.dvfsControl, 'NOT_IMPLEMENTED');
});

test('thermal pacing contracts concurrency at less than ten percent passive headroom', () => {
  const result = computeThermalPacing({
    temperatureC: 80, ambientC: 30, maxTempC: 85,
    inFlight: 24, cap: 32, telemetryMeasured: true
  });
  assert.equal(result.status, 'MEASURED');
  assert.equal(result.effectiveCap, 16);
  assert.equal(result.shouldQueue, true);
  assert.equal(result.action, 'CONTRACT_AND_QUEUE');
  assert.equal(result.dvfsControl, 'NOT_IMPLEMENTED');
});

test('energy per verified task is computed only from measured counter deltas', () => {
  const result = energyPerVerified({
    startUj: 1000000, endUj: 3500000, verifiedTasks: 10, measured: true
  });
  assert.equal(result.status, 'MEASURED');
  assert.equal(result.joules, 2.5);
  assert.equal(result.joulesPerVerified, 0.25);
});

test('RAPL counter wrap is handled only with a measured maximum range', () => {
  const result = energyPerVerified({
    startUj: 9000000, endUj: 1000000, maxEnergyRangeUj: 10000000,
    verifiedTasks: 4, measured: true
  });
  assert.equal(result.status, 'MEASURED');
  assert.equal(result.joules, 2);
  assert.equal(result.joulesPerVerified, 0.5);
  const missingRange = energyPerVerified({
    startUj: 9000000, endUj: 1000000, verifiedTasks: 4, measured: true
  });
  assert.equal(missingRange.status, 'NOT_MEASURED');
});

test('multi-package RAPL energy keeps per-package counters for independent wrap accounting', () => {
  const root = '/fixture';
  const files = {
    [path.join(root, 'power', 'intel-rapl:0', 'energy_uj')]: '9000000',
    [path.join(root, 'power', 'intel-rapl:0', 'max_energy_range_uj')]: '10000000',
    [path.join(root, 'power', 'intel-rapl:1', 'energy_uj')]: '2000000',
    [path.join(root, 'power', 'intel-rapl:1', 'max_energy_range_uj')]: '10000000'
  };
  const directories = { [path.join(root, 'power')]: ['intel-rapl:0', 'intel-rapl:1'], [path.join(root, 'thermal')]: [] };
  const telemetry = readHardwareTelemetry({
    platform: 'linux', powercapRoot: path.join(root, 'power'),
    thermalRoot: path.join(root, 'thermal'), fsImpl: mockFs(files, directories)
  });
  assert.equal(telemetry.energy.measured, true);
  assert.equal(telemetry.energy.energyUj, null);
  assert.equal(telemetry.energy.packageCounters.length, 2);
  const result = energyPerVerified({
    startCounters: telemetry.energy.packageCounters,
    endCounters: [
      { energyUj: 1000000, maxEnergyRangeUj: 10000000 },
      { energyUj: 3000000, maxEnergyRangeUj: 10000000 }
    ],
    verifiedTasks: 3,
    measured: true
  });
  assert.equal(result.joules, 3);
  assert.equal(result.joulesPerVerified, 1);
});

test('zero verified tasks cannot produce a joules-per-task metric', () => {
  const result = energyPerVerified({
    startUj: 1, endUj: 2, verifiedTasks: 0, measured: true
  });
  assert.equal(result.status, 'INVALID_DENOMINATOR');
});
