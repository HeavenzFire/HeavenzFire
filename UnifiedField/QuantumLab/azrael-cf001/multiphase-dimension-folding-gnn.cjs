'use strict';

// Bounded local GNN/MLP experiment over the existing gyroid-braid graph.
// Synthetic targets only. No network, sensors, subprocesses, agent dispatch, or external actions.

const crypto = require('node:crypto');
const { composeUnifiedField } = require('./field-composition.cjs');
const { runPhaseCoupling } = require('./tensor-phase-braid-swarm.cjs');
const { planGyroidialMesh, gyroidField } = require('../tensor-gyroidial-topology.cjs');

const PHASES = Object.freeze([0, (2 * Math.PI) / 3, (4 * Math.PI) / 3]);
const FOLD_SCALES = Object.freeze([1, 2, 3]);
const HIDDEN_UNITS = 16;
const EPOCHS = 240;
const LEARNING_RATE = 0.08;

function hash(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function fract(value) {
  return value - Math.floor(value);
}

function foldCoordinate(value, scale, phase) {
  return 2 * fract(value * scale + phase / (2 * Math.PI)) - 1;
}

function makeMesh(field) {
  const nodes = field.nodes.map((node, index) => ({
    id: node.id,
    cluster: 'multiphasic-72',
    role: 'local',
    position: node.normalizedCoordinates,
    tensor: {
      capabilities: ['fold', 'phase', 'infer'],
      capacity: 2,
      load: index % 5 === 0 ? 1 : 0
    }
  }));
  return planGyroidialMesh(nodes, {
    maxNeighbors: 3,
    maxDistance: 0.55,
    surfaceTolerance: 1.2
  });
}

function makeNeighborMap(mesh) {
  const neighbors = new Map(mesh.nodes.map(node => [node.id, new Set()]));
  for (const edge of mesh.edges) {
    neighbors.get(edge.from).add(edge.to);
    neighbors.get(edge.to).add(edge.from);
  }
  return neighbors;
}

function makeFeatures(field, mesh, phaseResult) {
  const neighbors = makeNeighborMap(mesh);
  const meshNodeById = new Map(mesh.nodes.map(node => [node.id, node]));
  const phaseValues = phaseResult.finalPhases;
  return field.nodes.map((node, index) => {
    const meshNode = meshNodeById.get(node.id);
    const adjacentIds = [...neighbors.get(node.id)];
    const neighborGyroid = adjacentIds.length
      ? adjacentIds.reduce((sum, id) => sum + meshNodeById.get(id).gyroidFieldValue, 0) / adjacentIds.length
      : meshNode.gyroidFieldValue;
    const neighborMeanCoordinates = adjacentIds.length
      ? ['x', 'y', 'z'].map(axis => adjacentIds.reduce((sum, id) => sum + meshNodeById.get(id).position[axis], 0) / adjacentIds.length)
      : [meshNode.position.x, meshNode.position.y, meshNode.position.z];
    const basePhase = phaseValues[index];
    const phaseChannels = PHASES.flatMap(offset => [
      Math.sin(basePhase + offset),
      Math.cos(basePhase + offset)
    ]);
    const folded = PHASES.flatMap((offset, phaseIndex) =>
      FOLD_SCALES.map(scale => foldCoordinate(
        node.normalizedCoordinates[['x', 'y', 'z'][phaseIndex]],
        scale,
        basePhase + offset
      ))
    );
    const base = [
      node.normalizedCoordinates.x * 2 - 1,
      node.normalizedCoordinates.y * 2 - 1,
      node.normalizedCoordinates.z * 2 - 1,
      meshNode.gyroidFieldValue / 3,
      ...phaseChannels,
      ...folded,
      ...neighborMeanCoordinates.map(value => value * 2 - 1),
      neighborGyroid / 3
    ];
    const target = Math.tanh(
      0.55 * (meshNode.gyroidFieldValue / 3) +
      0.18 * Math.sin(basePhase) +
      0.14 * Math.cos(basePhase + PHASES[1]) +
      0.10 * Math.sin(basePhase + PHASES[2]) +
      0.08 * (neighborGyroid / 3)
    );
    return Object.freeze({
      id: node.id,
      features: Object.freeze(base),
      target,
      neighborCount: adjacentIds.length,
      gyroidValue: meshNode.gyroidFieldValue,
      phase: basePhase
    });
  });
}

function createNetwork(inputSize, hiddenSize, seed = 0x5eed1234) {
  let state = seed >>> 0;
  function random() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  }
  const limit1 = Math.sqrt(6 / (inputSize + hiddenSize));
  const limit2 = Math.sqrt(6 / (hiddenSize + 1));
  const w1 = Array.from({ length: hiddenSize }, () =>
    Array.from({ length: inputSize }, () => (random() * 2 - 1) * limit1));
  const b1 = Array(hiddenSize).fill(0);
  const w2 = Array.from({ length: hiddenSize }, () => (random() * 2 - 1) * limit2);
  return { inputSize, hiddenSize, w1, b1, w2, b2: 0 };
}

function forward(network, input) {
  const hidden = network.w1.map((weights, j) =>
    Math.tanh(weights.reduce((sum, weight, i) => sum + weight * input[i], network.b1[j])));
  const output = Math.tanh(hidden.reduce((sum, value, j) => sum + value * network.w2[j], network.b2));
  return { hidden, output };
}

function trainNetwork(samples, options = {}) {
  const epochs = Number.isInteger(options.epochs)
    ? Math.max(1, Math.min(1000, options.epochs)) : EPOCHS;
  const learningRate = Number.isFinite(options.learningRate)
    ? Math.max(0.0001, Math.min(0.2, options.learningRate)) : LEARNING_RATE;
  if (!samples.length || samples.some(sample =>
    !Array.isArray(sample.features) || sample.features.length !== samples[0].features.length ||
    sample.features.some(value => !Number.isFinite(value)) || !Number.isFinite(sample.target))) {
    throw new TypeError('training samples must have equal finite feature vectors and finite targets');
  }

  const seed = Number.isInteger(options.seed) ? (options.seed >>> 0) : 0x5eed1234;
  const network = createNetwork(samples[0].features.length, HIDDEN_UNITS, seed);
  const history = [];
  for (let epoch = 0; epoch < epochs; epoch++) {
    const gW1 = network.w1.map(row => row.map(() => 0));
    const gB1 = Array(HIDDEN_UNITS).fill(0);
    const gW2 = Array(HIDDEN_UNITS).fill(0);
    let gB2 = 0;
    let loss = 0;

    for (const sample of samples) {
      const { hidden, output } = forward(network, sample.features);
      const error = output - sample.target;
      loss += error * error;
      const dOutput = (2 * error / samples.length) * (1 - output * output);
      gB2 += dOutput;
      for (let j = 0; j < HIDDEN_UNITS; j++) {
        gW2[j] += dOutput * hidden[j];
        const dHidden = dOutput * network.w2[j] * (1 - hidden[j] * hidden[j]);
        gB1[j] += dHidden;
        for (let i = 0; i < network.inputSize; i++) {
          gW1[j][i] += dHidden * sample.features[i];
        }
      }
    }

    for (let j = 0; j < HIDDEN_UNITS; j++) {
      network.b1[j] -= learningRate * gB1[j];
      network.w2[j] -= learningRate * gW2[j];
      for (let i = 0; i < network.inputSize; i++) {
        network.w1[j][i] -= learningRate * gW1[j][i];
      }
    }
    network.b2 -= learningRate * gB2;
    if (epoch === 0 || epoch === Math.floor(epochs / 2) || epoch === epochs - 1) {
      history.push({ epoch: epoch + 1, trainMse: Number((loss / samples.length).toFixed(10)) });
    }
  }
  return { network, epochs, learningRate, history };
}

function evaluate(network, samples) {
  if (!samples.length) return { count: 0, mse: null, mae: null, predictions: [] };
  let squared = 0;
  let absolute = 0;
  const predictions = samples.map(sample => {
    const prediction = forward(network, sample.features).output;
    const error = prediction - sample.target;
    squared += error * error;
    absolute += Math.abs(error);
    return {
      id: sample.id,
      target: Number(sample.target.toFixed(8)),
      prediction: Number(prediction.toFixed(8)),
      absoluteError: Number(Math.abs(error).toFixed(8))
    };
  });
  return {
    count: samples.length,
    mse: Number((squared / samples.length).toFixed(10)),
    mae: Number((absolute / samples.length).toFixed(10)),
    predictions
  };
}

function runMultiphaseDimensionFolding(options = {}) {
  const startedAt = new Date().toISOString();
  const field = composeUnifiedField({ strands: 3 });
  const mesh = makeMesh(field);
  const phase = runPhaseCoupling(field, options.phase || {});
  const samples = makeFeatures(field, mesh, phase);
  const validation = samples.filter((_, index) => index % 4 === 0);
  const training = samples.filter((_, index) => index % 4 !== 0);
  const trained = trainNetwork(training, options.training || {});
  const trainMetrics = evaluate(trained.network, training);
  const validationMetrics = evaluate(trained.network, validation);
  const baselineMean = training.reduce((sum, sample) => sum + sample.target, 0) / training.length;
  const baselineMse = validation.reduce((sum, sample) =>
    sum + (baselineMean - sample.target) ** 2, 0) / validation.length;

  const graphDigest = hash({
    nodes: field.nodes.map(node => ({ id: node.id, coordinates: node.normalizedCoordinates })),
    edges: mesh.edges
  });
  const report = {
    schema: 'heavenzfire.multiphase-dimension-folding-gnn.v1',
    mode: 'FINITE_LOCAL_SYNTHETIC_TRAINING',
    startedAt,
    completedAt: new Date().toISOString(),
    architecture: {
      geometryNodes: field.nodeCount,
      gyroidMeshEdges: mesh.edgeCount,
      braidStrands: 3,
      braidLayers: 24,
      phaseChannels: PHASES.length,
      phaseOffsetsRadians: PHASES,
      foldingScales: FOLD_SCALES,
      foldedCoordinateCount: PHASES.length * FOLD_SCALES.length,
      inputDimensions: samples[0].features.length,
      hiddenUnits: HIDDEN_UNITS,
      outputDimensions: 1,
      graphMessagePassing: 'mean-neighbor-gyroid-scalar',
      graphSha256: graphDigest
    },
    training: {
      sampleCount: samples.length,
      trainCount: training.length,
      validationCount: validation.length,
      epochs: trained.epochs,
      learningRate: trained.learningRate,
      trainMse: trainMetrics.mse,
      trainMae: trainMetrics.mae,
      validationMse: validationMetrics.mse,
      validationMae: validationMetrics.mae,
      constantMeanBaselineValidationMse: Number(baselineMse.toFixed(10)),
      lossHistory: trained.history
    },
    validationPredictions: validationMetrics.predictions,
    swarmCompatibility: {
      logicalRoleCount: 16,
      executionConcurrency: 1,
      autonomousDispatch: false
    },
    boundaries: {
      syntheticTargetsOnly: true,
      externalData: false,
      sensorAccess: false,
      networkAccess: false,
      persistentWorkers: false,
      physicalPhaseClaims: false,
      externalEntityDetection: false
    },
    interpretation: 'A small graph-feature MLP trained on deterministic synthetic targets over the gyroid-informed mesh. Validation metrics describe this dataset only; they do not establish physical effects, general intelligence, or superiority over other models.'
  };
  report.reportSha256 = hash(report);
  return Object.freeze(report);
}

module.exports = {
  PHASES,
  makeMesh,
  FOLD_SCALES,
  foldCoordinate,
  makeFeatures,
  createNetwork,
  forward,
  trainNetwork,
  evaluate,
  runMultiphaseDimensionFolding
};
