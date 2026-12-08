'use strict';

// AZRAEL Observatory: deterministic geometry + synthetic-only experiment primitives.
// No sensors, network, process execution, entity detection, or external claims.

const crypto = require('node:crypto');

const PROVENANCE = Object.freeze({
  SIMULATED: 'simulated',
  PHYSICAL: 'physical_measurement',
  DERIVED: 'calculated_from_measurement'
});
const PHI = (1 + Math.sqrt(5)) / 2;

function build72NodeGeometry() {
  const count = 72;
  return Array.from({ length: count }, (_, index) => {
    const y = 1 - (2 * (index + 0.5)) / count;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = 2 * Math.PI * index / PHI;
    const x = Math.cos(theta) * radius;
    const z = Math.sin(theta) * radius;
    return Object.freeze({
      id: 'node-' + String(index + 1).padStart(2, '0'),
      index,
      ring: Math.floor(index / 12) + 1,
      phaseRadians: theta,
      position: Object.freeze({ x, y, z }),
      radius: 1
    });
  });
}

function seededRandom(seed) {
  let state = Number(seed) >>> 0;
  if (state === 0) state = 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(random) {
  const u1 = Math.max(Number.EPSILON, random());
  const u2 = random();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function generateSyntheticDataset(options = {}) {
  const count = Number.isInteger(options.count) ? Math.min(Math.max(options.count, 20), 10000) : 240;
  const seed = Number.isInteger(options.seed) ? options.seed : 20261204;
  const mean = Number.isFinite(options.mean) ? options.mean : 0;
  const standardDeviation = Number.isFinite(options.standardDeviation)
    ? Math.max(0, options.standardDeviation) : 1;
  const injectedShift = Number.isFinite(options.injectedShift) ? options.injectedShift : 0;
  const random = seededRandom(seed);
  const half = Math.floor(count / 2);
  const rows = [];
  for (let i = 0; i < count; i++) {
    const condition = i < half ? 'baseline' : 'comparison';
    const shift = condition === 'comparison' ? injectedShift : 0;
    rows.push(Object.freeze({
      observationId: 'sim-' + String(i + 1).padStart(5, '0'),
      timestampOffsetMs: i * 1000,
      channel: 'synthetic-control',
      condition,
      value: mean + shift + gaussian(random) * standardDeviation,
      unit: 'arbitrary-unit',
      provenance: PROVENANCE.SIMULATED,
      sourceId: 'seed:' + seed
    }));
  }
  return Object.freeze(rows);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function summarize(values) {
  if (!values.length) throw new Error('at_least_one_value_required');
  const center = median(values);
  const mad = median(values.map(value => Math.abs(value - center)));
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / values.length;
  return { count: values.length, median: center, mad, mean, standardDeviation: Math.sqrt(variance) };
}

function analyzeDataset(rows, options = {}) {
  if (!Array.isArray(rows) || rows.length < 20) throw new Error('minimum_20_observations_required');
  for (const row of rows) {
    if (!row || !Number.isFinite(row.value) ||
        ![PROVENANCE.SIMULATED, PROVENANCE.PHYSICAL, PROVENANCE.DERIVED].includes(row.provenance)) {
      throw new Error('invalid_observation_or_provenance');
    }
  }
  const baseline = rows.filter(row => row.condition === 'baseline');
  const comparison = rows.filter(row => row.condition === 'comparison');
  if (baseline.length < 10 || comparison.length < 10) throw new Error('minimum_10_per_condition_required');
  const base = summarize(baseline.map(row => row.value));
  const test = summarize(comparison.map(row => row.value));
  const pooled = summarize(rows.map(row => row.value));
  const robustScale = base.mad * 1.4826;
  const scale = robustScale > Number.EPSILON ? robustScale : base.standardDeviation;
  const delta = test.median - base.median;
  const robustScore = scale > Number.EPSILON ? delta / scale : (delta === 0 ? 0 : null);
  const threshold = Number.isFinite(options.threshold) ? Math.max(1, options.threshold) : 3.5;
  const simulatedOnly = rows.every(row => row.provenance === PROVENANCE.SIMULATED);
  const hasPhysical = rows.some(row => row.provenance === PROVENANCE.PHYSICAL);
  const classification = robustScore !== null && Math.abs(robustScore) >= threshold
    ? 'candidate-statistical-deviation' : 'no-threshold-exceedance';
  return Object.freeze({
    schemaVersion: 1,
    analysis: 'baseline-vs-comparison-median-mad',
    classification,
    robustScore,
    threshold,
    deltaMedian: delta,
    baseline: base,
    comparison: test,
    allRows: pooled,
    provenance: { simulatedOnly, containsPhysicalMeasurements: hasPhysical, rowCount: rows.length },
    interpretation: simulatedOnly
      ? 'Synthetic demonstration only; this result is not a physical observation. A statistical deviation does not identify a cause or an entity.'
      : 'Statistical deviation only; it does not identify a cause or an entity.',
    limitations: ['No causal inference.', 'No supernatural detection claim.', 'Sensor calibration and independent replication are required for physical studies.']
  });
}

function observationDigest(observation, previousHash = 'GENESIS') {
  const canonical = JSON.stringify({ previousHash, observation });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

module.exports = {
  PROVENANCE,
  build72NodeGeometry,
  generateSyntheticDataset,
  analyzeDataset,
  observationDigest
};
