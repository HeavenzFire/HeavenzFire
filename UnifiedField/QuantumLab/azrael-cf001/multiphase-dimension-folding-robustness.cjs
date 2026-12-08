'use strict';

// Ten-seed initialization robustness benchmark; fixed data split and training protocol.
const crypto = require('node:crypto');
const { composeUnifiedField } = require('./field-composition.cjs');
const { runPhaseCoupling } = require('./tensor-phase-braid-swarm.cjs');
const {
  makeMesh, makeFeatures, trainNetwork, evaluate
} = require('./multiphase-dimension-folding-gnn.cjs');

function hash(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function summarize(values) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  return {
    mean: Number(mean.toFixed(10)),
    standardDeviation: Number(Math.sqrt(variance).toFixed(10)),
    min: Number(Math.min(...values).toFixed(10)),
    max: Number(Math.max(...values).toFixed(10))
  };
}
function runTenSeedBenchmark(options = {}) {
  const startedAt = new Date().toISOString();
  const field = composeUnifiedField({ strands: 3 });
  const mesh = makeMesh(field);
  const phase = runPhaseCoupling(field, options.phase || {});
  const samples = makeFeatures(field, mesh, phase);
  const validation = samples.filter((_, i) => i % 4 === 0);
  const training = samples.filter((_, i) => i % 4 !== 0);
  const baselineMean = training.reduce((sum, s) => sum + s.target, 0) / training.length;
  const baselineMse = validation.reduce((sum, s) => sum + (baselineMean - s.target) ** 2, 0) / validation.length;
  const seeds = Array.from({ length: 10 }, (_, i) => 1001 + i);
  const runs = seeds.map(seed => {
    const trained = trainNetwork(training, { seed, epochs: 240, learningRate: 0.08 });
    const trainMetrics = evaluate(trained.network, training);
    const validationMetrics = evaluate(trained.network, validation);
    return {
      seed,
      epochs: trained.epochs,
      learningRate: trained.learningRate,
      trainMse: trainMetrics.mse,
      trainMae: trainMetrics.mae,
      validationMse: validationMetrics.mse,
      validationMae: validationMetrics.mae,
      firstEpochMse: trained.history[0].trainMse,
      finalEpochMse: trained.history.at(-1).trainMse,
      beatsConstantBaseline: validationMetrics.mse < baselineMse
    };
  });
  const valMses = runs.map(r => r.validationMse);
  const valMaes = runs.map(r => r.validationMae);
  const report = {
    schema: 'heavenzfire.multiphase-dimension-folding-robustness.v1',
    mode: 'FINITE_LOCAL_TEN_SEED_SYNTHETIC_BENCHMARK',
    startedAt,
    completedAt: new Date().toISOString(),
    protocol: {
      seeds,
      runs: runs.length,
      geometryNodes: field.nodeCount,
      meshEdges: mesh.edgeCount,
      trainSamples: training.length,
      heldOutSamples: validation.length,
      epochsPerRun: 240,
      learningRate: 0.08,
      fixedDataSplit: true,
      fixedPhaseInitialization: true
    },
    baseline: {
      type: 'constant training-target mean',
      validationMse: Number(baselineMse.toFixed(10))
    },
    aggregate: {
      validationMse: summarize(valMses),
      validationMae: summarize(valMaes),
      runsBeatingBaseline: runs.filter(r => r.beatsConstantBaseline).length,
      totalRuns: runs.length
    },
    runs,
    boundaries: {
      syntheticTargetsOnly: true,
      externalData: false,
      networkAccess: false,
      sensorAccess: false,
      persistentWorkers: false,
      autonomousDispatch: false
    },
    interpretation: 'Ten independent weight initializations on one fixed synthetic dataset and fixed holdout split. This measures initialization sensitivity only, not dataset generalization, physical effects, or real-world performance.'
  };
  report.reportSha256 = hash(report);
  return Object.freeze(report);
}
module.exports = { runTenSeedBenchmark };
