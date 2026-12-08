'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PHASES, FOLD_SCALES, foldCoordinate, createNetwork, forward,
  trainNetwork, evaluate, runMultiphaseDimensionFolding
} = require('./multiphase-dimension-folding-gnn.cjs');

test('three phase channels and three folding scales are explicit', () => {
  assert.equal(PHASES.length, 3);
  assert.deepEqual(FOLD_SCALES, [1, 2, 3]);
});

test('folded coordinates remain in [-1, 1)', () => {
  for (const value of [-10, -1, 0, 0.25, 1, 10]) {
    const folded = foldCoordinate(value, 3, Math.PI / 3);
    assert.ok(folded >= -1 && folded < 1);
  }
});

test('network forward pass is deterministic and finite', () => {
  const network = createNetwork(23, 16);
  const input = Array(23).fill(0.1);
  assert.deepEqual(forward(network, input), forward(network, input));
  assert.ok(Number.isFinite(forward(network, input).output));
});

test('training lowers or preserves training loss on a small synthetic set', () => {
  const samples = Array.from({ length: 24 }, (_, i) => ({
    id: 'sample-' + i,
    features: [i / 24, Math.sin(i), Math.cos(i)],
    target: Math.tanh(i / 24 + 0.2 * Math.sin(i))
  }));
  const trained = trainNetwork(samples, { epochs: 180, learningRate: 0.05 });
  assert.equal(trained.epochs, 180);
  assert.ok(trained.history.at(-1).trainMse < trained.history[0].trainMse);
  assert.equal(evaluate(trained.network, samples).count, 24);
});

test('full multiphase folding run produces finite held-out metrics', () => {
  const report = runMultiphaseDimensionFolding();
  assert.equal(report.mode, 'FINITE_LOCAL_SYNTHETIC_TRAINING');
  assert.equal(report.architecture.geometryNodes, 72);
  assert.equal(report.architecture.phaseChannels, 3);
  assert.equal(report.architecture.foldedCoordinateCount, 9);
  assert.equal(report.architecture.inputDimensions, 23);
  assert.equal(report.training.trainCount, 54);
  assert.equal(report.training.validationCount, 18);
  assert.ok(Number.isFinite(report.training.validationMse));
  assert.ok(Number.isFinite(report.training.constantMeanBaselineValidationMse));
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
  assert.equal(report.boundaries.networkAccess, false);
  assert.equal(report.boundaries.sensorAccess, false);
  assert.equal(report.boundaries.persistentWorkers, false);
});

test('training rejects malformed feature vectors', () => {
  assert.throws(() => trainNetwork([{ features: [1, NaN], target: 0 }]), /finite/);
});
