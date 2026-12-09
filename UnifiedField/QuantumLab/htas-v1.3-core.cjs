'use strict';

const fs = require('node:fs');
const path = require('node:path');

const EVIDENCE_DIMENSIONS = 10;
const GEOMETRY_SPACE = 'S9 in R10';
const MAX_THERMAL_HEADROOM_FRACTION = 0.10;

function assertFiniteVector10(vector, name = 'vector') {
  if (!Array.isArray(vector) || vector.length !== EVIDENCE_DIMENSIONS) {
    throw new TypeError(name + '_must_have_exactly_10_dimensions');
  }
  for (const value of vector) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError(name + '_coordinates_must_be_finite_numbers');
    }
  }
  return vector;
}

function assertVector10(vector, name = 'evidence') {
  assertFiniteVector10(vector, name);
  if (vector.some(value => value < 0 || value > 1)) {
    throw new TypeError(name + '_coordinates_must_be_in_[0,1]');
  }
  return vector;
}

function normalizeEvidence10D(vector) {
  assertVector10(vector);
  const magnitude = Math.hypot(...vector);
  if (!Number.isFinite(magnitude) || magnitude === 0) {
    throw new RangeError('evidence_vector_magnitude_must_be_positive');
  }
  return {
    unitVector: vector.map(value => value / magnitude),
    magnitude
  };
}

function sphericalGeodesicS9(left, right) {
  assertFiniteVector10(left, 'left_vector');
  assertFiniteVector10(right, 'right_vector');
  const leftMagnitude = Math.hypot(...left);
  const rightMagnitude = Math.hypot(...right);
  if (leftMagnitude === 0 || rightMagnitude === 0) {
    throw new RangeError('geodesic_vectors_must_have_positive_magnitude');
  }
  let dot = 0;
  for (let i = 0; i < EVIDENCE_DIMENSIONS; i += 1) {
    dot += (left[i] / leftMagnitude) * (right[i] / rightMagnitude);
  }
  const clampedDot = Math.max(-1, Math.min(1, dot));
  if (clampedDot >= 1 - 1e-14) return 0;
  if (clampedDot <= -1 + 1e-14) return Math.PI;
  return Math.acos(clampedDot);
}

function evaluate10DVeto(vector, options = {}) {
  const reference = options.reference || Array(EVIDENCE_DIMENSIONS).fill(1);
  const maxAngle = options.maxAngle === undefined ? 0.45 : options.maxAngle;
  const minMagnitude = options.minMagnitude === undefined ? 1.5 : options.minMagnitude;
  if (!Number.isFinite(maxAngle) || maxAngle < 0 || maxAngle > Math.PI) {
    throw new RangeError('maxAngle_must_be_in_[0,pi]');
  }
  if (!Number.isFinite(minMagnitude) || minMagnitude < 0) {
    throw new RangeError('minMagnitude_must_be_nonnegative');
  }
  const normalized = normalizeEvidence10D(vector);
  const angle = sphericalGeodesicS9(vector, reference);
  const lowStrength = normalized.magnitude < minMagnitude;
  const directionMismatch = angle > maxAngle;
  const veto = lowStrength || directionMismatch;
  return {
    decision: veto ? -1 : 0,
    veto,
    reason: lowStrength ? 'insufficient_evidence_magnitude'
      : directionMismatch ? 'evidence_direction_outside_allow_region'
        : 'geometry_no_veto_policy_still_required',
    geometry: GEOMETRY_SPACE,
    dimensions: EVIDENCE_DIMENSIONS,
    angleRadians: angle,
    magnitude: normalized.magnitude
  };
}

function evaluateAdmission(policyDecision, geometryResult) {
  if (![-1, 0, 1].includes(policyDecision)) {
    return { decision: 0, label: 'ABSTAIN', reason: 'invalid_policy_decision' };
  }
  if (policyDecision === -1) {
    return { decision: -1, label: 'DENY', reason: 'policy_veto' };
  }
  if (policyDecision === 0) {
    return { decision: 0, label: 'ABSTAIN', reason: 'policy_abstain' };
  }
  if (!geometryResult || typeof geometryResult.veto !== 'boolean') {
    return { decision: 0, label: 'ABSTAIN', reason: 'geometry_evidence_missing' };
  }
  if (geometryResult.veto || geometryResult.decision === -1) {
    return { decision: -1, label: 'DENY', reason: geometryResult.reason || 'geometry_veto' };
  }
  return { decision: 1, label: 'ALLOW', reason: 'policy_allow_and_geometry_no_veto' };
}

function readMaybe(fsImpl, filePath) {
  try {
    if (!fsImpl.existsSync(filePath)) return null;
    const value = fsImpl.readFileSync(filePath, 'utf8').trim();
    return value.length ? value : null;
  } catch {
    return null;
  }
}

function readHardwareTelemetry(options = {}) {
  const platform = options.platform || process.platform;
  const fsImpl = options.fsImpl || fs;
  const powercapRoot = options.powercapRoot || '/sys/class/powercap';
  const thermalRoot = options.thermalRoot || '/sys/class/thermal';
  if (platform !== 'linux') {
    return {
      status: 'NOT_MEASURED',
      energy: { measured: false, energyUj: null, maxEnergyRangeUj: null, reason: 'unsupported_platform' },
      thermal: { measured: false, maxTempC: null, zones: [], reason: 'unsupported_platform' }
    };
  }

  const energyPackages = [];
  try {
    for (const entry of fsImpl.readdirSync(powercapRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^(intel-rapl|amd-rapl|rapl):\d+$/.test(entry.name)) continue;
      const dir = path.join(powercapRoot, entry.name);
      const energyText = readMaybe(fsImpl, path.join(dir, 'energy_uj'));
      if (energyText === null || !/^\d+$/.test(energyText)) continue;
      const rangeText = readMaybe(fsImpl, path.join(dir, 'max_energy_range_uj'));
      energyPackages.push({
        energyUj: Number(energyText),
        maxEnergyRangeUj: rangeText !== null && /^\d+$/.test(rangeText) ? Number(rangeText) : null
      });
    }
  } catch {
    // Missing powercap is represented explicitly below.
  }

  const energyMeasured = energyPackages.length > 0 &&
    energyPackages.every(item => Number.isSafeInteger(item.energyUj) && item.energyUj >= 0);
  const energy = energyMeasured ? {
    measured: true,
    energyUj: energyPackages.length === 1 ? energyPackages[0].energyUj : null,
    maxEnergyRangeUj: energyPackages.length === 1 ? energyPackages[0].maxEnergyRangeUj : null,
    packages: energyPackages.length,
    packageCounters: energyPackages,
    reason: null
  } : {
    measured: false, energyUj: null, maxEnergyRangeUj: null,
    reason: 'rapl_powercap_counter_unavailable'
  };

  const zones = [];
  try {
    for (const entry of fsImpl.readdirSync(thermalRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^thermal_zone\d+$/.test(entry.name)) continue;
      const dir = path.join(thermalRoot, entry.name);
      const raw = readMaybe(fsImpl, path.join(dir, 'temp'));
      if (raw === null || !/^-?\d+$/.test(raw)) continue;
      const numeric = Number(raw);
      const tempC = Math.abs(numeric) >= 1000 ? numeric / 1000 : numeric;
      if (!Number.isFinite(tempC) || tempC < -50 || tempC > 250) continue;
      zones.push({ zone: entry.name, type: readMaybe(fsImpl, path.join(dir, 'type')) || 'unknown', tempC });
    }
  } catch {
    // Missing thermal zones are represented explicitly below.
  }
  const thermal = zones.length ? {
    measured: true,
    maxTempC: Math.max(...zones.map(zone => zone.tempC)),
    zones,
    reason: null
  } : {
    measured: false, maxTempC: null, zones: [],
    reason: 'thermal_zones_unavailable'
  };

  return {
    status: energy.measured && thermal.measured ? 'MEASURED'
      : energy.measured || thermal.measured ? 'PARTIAL_MEASUREMENT'
        : 'NOT_MEASURED',
    energy,
    thermal
  };
}

function computeThermalPacing({
  temperatureC,
  ambientC,
  maxTempC,
  inFlight = 0,
  cap = 32,
  telemetryMeasured = true
} = {}) {
  if (!Number.isSafeInteger(cap) || cap < 1 || !Number.isSafeInteger(inFlight) || inFlight < 0) {
    throw new RangeError('cap_and_inFlight_must_be_nonnegative_integers');
  }
  const validMeasurements = telemetryMeasured === true &&
    Number.isFinite(temperatureC) && Number.isFinite(ambientC) &&
    Number.isFinite(maxTempC) && maxTempC > ambientC &&
    temperatureC >= ambientC - 5 && temperatureC <= maxTempC + 20;
  if (!validMeasurements) {
    return {
      status: 'NOT_MEASURED',
      effectiveCap: cap,
      shouldQueue: false,
      headroomFraction: null,
      dvfsControl: 'NOT_IMPLEMENTED',
      measuredFrequencyGhz: null
    };
  }

  const envelope = maxTempC - ambientC;
  const headroomFraction = Math.max(0, Math.min(1, (maxTempC - temperatureC) / envelope));
  let effectiveCap = cap;
  if (headroomFraction <= MAX_THERMAL_HEADROOM_FRACTION) {
    effectiveCap = Math.max(1, Math.floor(cap * 0.5));
  } else if (headroomFraction <= 0.20) {
    effectiveCap = Math.max(1, Math.floor(cap * 0.75));
  }
  return {
    status: 'MEASURED',
    effectiveCap,
    shouldQueue: inFlight >= effectiveCap,
    headroomFraction,
    action: effectiveCap < cap ? 'CONTRACT_AND_QUEUE' : 'NORMAL_PACING',
    dvfsControl: 'NOT_IMPLEMENTED',
    measuredFrequencyGhz: null
  };
}

function energyPerVerified({
  startUj,
  endUj,
  maxEnergyRangeUj = null,
  startCounters,
  endCounters,
  verifiedTasks,
  measured = true
} = {}) {
  if (measured !== true) {
    return { status: 'NOT_MEASURED', joules: null, joulesPerVerified: null };
  }
  if (!Number.isSafeInteger(verifiedTasks) || verifiedTasks <= 0) {
    return { status: 'INVALID_DENOMINATOR', joules: null, joulesPerVerified: null };
  }
  let deltaUj = 0;
  if (Array.isArray(startCounters) || Array.isArray(endCounters)) {
    if (!Array.isArray(startCounters) || !Array.isArray(endCounters) ||
        startCounters.length === 0 || startCounters.length !== endCounters.length) {
      return { status: 'NOT_MEASURED', joules: null, joulesPerVerified: null, reason: 'package_counter_set_mismatch' };
    }
    for (let i = 0; i < startCounters.length; i += 1) {
      const start = startCounters[i] && startCounters[i].energyUj;
      const end = endCounters[i] && endCounters[i].energyUj;
      const range = (endCounters[i] && endCounters[i].maxEnergyRangeUj) ??
        (startCounters[i] && startCounters[i].maxEnergyRangeUj);
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
        return { status: 'NOT_MEASURED', joules: null, joulesPerVerified: null, reason: 'invalid_package_counter' };
      }
      if (end >= start) {
        deltaUj += end - start;
      } else if (Number.isSafeInteger(range) && range > start && end >= 0) {
        deltaUj += (range - start) + end;
      } else {
        return { status: 'NOT_MEASURED', joules: null, joulesPerVerified: null, reason: 'counter_wrap_range_unavailable' };
      }
    }
  } else {
    if (!Number.isSafeInteger(startUj) || !Number.isSafeInteger(endUj)) {
      return { status: 'NOT_MEASURED', joules: null, joulesPerVerified: null };
    }
    if (endUj >= startUj) {
      deltaUj = endUj - startUj;
    } else if (Number.isSafeInteger(maxEnergyRangeUj) && maxEnergyRangeUj > startUj && endUj >= 0) {
      deltaUj = (maxEnergyRangeUj - startUj) + endUj;
    } else {
      return { status: 'NOT_MEASURED', joules: null, joulesPerVerified: null, reason: 'counter_wrap_range_unavailable' };
    }
  }
  const joules = deltaUj / 1_000_000;
  return {
    status: 'MEASURED',
    joules,
    joulesPerVerified: joules / verifiedTasks,
    verifiedTasks
  };
}

module.exports = {
  EVIDENCE_DIMENSIONS,
  GEOMETRY_SPACE,
  MAX_THERMAL_HEADROOM_FRACTION,
  normalizeEvidence10D,
  sphericalGeodesicS9,
  evaluate10DVeto,
  evaluateAdmission,
  readHardwareTelemetry,
  computeThermalPacing,
  energyPerVerified
};
