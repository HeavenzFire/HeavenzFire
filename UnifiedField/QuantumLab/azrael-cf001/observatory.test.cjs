'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PROVENANCE, build72NodeGeometry, generateSyntheticDataset,
  analyzeDataset, observationDigest
} = require('./observatory.cjs');

test('72-node geometry is deterministic and lies on the unit sphere', () => {
  const a = build72NodeGeometry();
  const b = build72NodeGeometry();
  assert.equal(a.length, 72);
  assert.deepEqual(a, b);
  for (const node of a) {
    const { x, y, z } = node.position;
    assert.ok(Math.abs(Math.sqrt(x*x + y*y + z*z) - 1) < 1e-12);
  }
  assert.equal(new Set(a.map(node => node.id)).size, 72);
});

test('synthetic controls are reproducible and explicitly labelled', () => {
  const a = generateSyntheticDataset({ seed: 17, count: 80 });
  const b = generateSyntheticDataset({ seed: 17, count: 80 });
  assert.deepEqual(a, b);
  assert.equal(a.length, 80);
  assert.ok(a.every(row => row.provenance === PROVENANCE.SIMULATED));
});

test('null synthetic experiment does not exceed anomaly threshold', () => {
  const rows = generateSyntheticDataset({ seed: 2026, count: 400 });
  const result = analyzeDataset(rows);
  assert.equal(result.provenance.simulatedOnly, true);
  assert.equal(result.classification, 'no-threshold-exceedance');
  assert.match(result.interpretation, /not a physical observation/);
});

test('positive-control shift is detected as a statistical deviation, not an entity', () => {
  const rows = generateSyntheticDataset({ seed: 2026, count: 400, injectedShift: 5 });
  const result = analyzeDataset(rows);
  assert.equal(result.classification, 'candidate-statistical-deviation');
  assert.match(result.interpretation, /does not identify a cause or an entity/);
});

test('invalid provenance and undersized groups are rejected', () => {
  assert.throws(() => analyzeDataset([{ value: 1, provenance: 'unknown' }]), /minimum_20/);
  const rows = generateSyntheticDataset({ count: 40 }).map(row => ({ ...row }));
  rows[0].provenance = 'unknown';
  assert.throws(() => analyzeDataset(rows), /invalid_observation_or_provenance/);
});

test('observation digest is stable and chain-sensitive', () => {
  const row = { id: 'x', value: 1, provenance: PROVENANCE.SIMULATED };
  assert.equal(observationDigest(row), observationDigest(row));
  assert.notEqual(observationDigest(row), observationDigest(row, 'different-parent'));
});
