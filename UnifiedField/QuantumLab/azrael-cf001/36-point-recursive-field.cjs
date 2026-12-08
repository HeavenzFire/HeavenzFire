'use strict';

// Bounded fixed-point iteration over a 36-node gyroid-informed braid graph.
// "Recursive" denotes repeated state refinement, not unbounded call-stack recursion.
// Local deterministic computation only: no network, sensors, subprocesses, or dispatch.

const crypto = require('node:crypto');
const { buildBraidedTopology } = require('./braid-topology.cjs');
const { gyroidField, planGyroidialMesh } = require('../tensor-gyroidial-topology.cjs');

const NODE_COUNT = 36;
const STRANDS = 3;
const LAYERS = NODE_COUNT / STRANDS;
const FOLD_SCALES = Object.freeze([1, 2, 3]);
const PHASE_OFFSETS = Object.freeze([0, (2 * Math.PI) / 3, (4 * Math.PI) / 3]);

function hash(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function buildGeometry(count = NODE_COUNT) {
  if (count !== NODE_COUNT) throw new RangeError('this profile requires exactly 36 points');
  const phi = (1 + Math.sqrt(5)) / 2;
  return Array.from({ length: count }, (_, index) => {
    const y = 1 - (2 * (index + 0.5)) / count;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = (2 * Math.PI * index) / phi;
    const position = Object.freeze({
      x: Math.cos(theta) * radius,
      y,
      z: Math.sin(theta) * radius
    });
    const normalized = Object.freeze({
      x: (position.x + 1) / 2,
      y: (position.y + 1) / 2,
      z: (position.z + 1) / 2
    });
    return Object.freeze({ id: 'field-36-' + String(index + 1).padStart(2, '0'), index, position, normalized });
  });
}

function foldCoordinate(value, scale, phase) {
  const shifted = value * scale + phase / (2 * Math.PI);
  return 2 * (shifted - Math.floor(shifted)) - 1;
}

function makeProfileGraph() {
  const geometry = buildGeometry();
  const braid = buildBraidedTopology({ nodeCount: NODE_COUNT, strands: STRANDS });
  const nodes = geometry.map((point, index) => {
    const braidNode = braid.nodes[index];
    return Object.freeze({
      id: point.id,
      index,
      position: point.position,
      normalizedCoordinates: point.normalized,
      braid: Object.freeze({ strand: braidNode.strand, lane: braidNode.lane, layer: braidNode.layer }),
      gyroidValue: Number(gyroidField(point.normalized).toFixed(12))
    });
  });
  const idByBraidId = new Map(braid.nodes.map((node, index) => [node.id, nodes[index].id]));
  const braidEdges = braid.edges.map(edge => Object.freeze({
    from: idByBraidId.get(edge.from),
    to: idByBraidId.get(edge.to),
    kind: edge.kind
  }));
  const tensorNodes = nodes.map((node, index) => ({
    id: node.id,
    cluster: 'azrael-36',
    role: 'local',
    position: node.normalizedCoordinates,
    tensor: { capabilities: ['fold', 'iterate', 'verify'], capacity: 1, load: index % 7 === 0 ? 1 : 0 }
  }));
  const mesh = planGyroidialMesh(tensorNodes, {
    maxNeighbors: 3,
    maxDistance: 0.62,
    surfaceTolerance: 1.2
  });
  const edges = braidEdges.concat(mesh.edges.map(edge => Object.freeze({
    from: edge.from, to: edge.to, kind: 'gyroid-mesh'
  })));
  const ids = new Set(nodes.map(node => node.id));
  if (ids.size !== NODE_COUNT || edges.some(edge =>
    !ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to)) {
    throw new Error('36_point_graph_integrity_failure');
  }
  return Object.freeze({
    schema: 'heavenzfire.azrael.36-point-recursive-field.v1',
    mode: 'FINITE_LOCAL_FIXED_POINT_SIMULATION',
    nodeCount: NODE_COUNT,
    strands: STRANDS,
    layers: LAYERS,
    braidEdgeCount: braidEdges.length,
    gyroidMeshEdgeCount: mesh.edgeCount,
    edgeCount: edges.length,
    nodes: Object.freeze(nodes),
    edges: Object.freeze(edges),
    graphSha256: hash({ nodes, edges }),
    boundaries: Object.freeze({
      networkAccess: false, sensorAccess: false, subprocesses: false,
      taskDispatch: false, physicalFieldMeasurement: false,
      unboundedExecution: false
    })
  });
}

function normalizeOptions(options = {}) {
  const maxIterations = options.maxIterations === undefined ? 160 : options.maxIterations;
  const tolerance = options.tolerance === undefined ? 1e-9 : options.tolerance;
  const damping = options.damping === undefined ? 0.65 : options.damping;
  if (!Number.isInteger(maxIterations) || maxIterations < 1 || maxIterations > 256) {
    throw new RangeError('maxIterations must be an integer in [1, 256]');
  }
  if (!Number.isFinite(tolerance) || tolerance <= 0 || tolerance > 0.01) {
    throw new RangeError('tolerance must be finite and in (0, 0.01]');
  }
  if (!Number.isFinite(damping) || damping < 0.1 || damping > 0.95) {
    throw new RangeError('damping must be finite and in [0.1, 0.95]');
  }
  return { maxIterations, tolerance, damping };
}

function run36PointRecursiveField(options = {}) {
  const config = normalizeOptions(options);
  const graph = makeProfileGraph();
  const indexById = new Map(graph.nodes.map((node, index) => [node.id, index]));
  const neighbors = graph.nodes.map(() => new Set());
  for (const edge of graph.edges) {
    const a = indexById.get(edge.from);
    const b = indexById.get(edge.to);
    neighbors[a].add(b);
    neighbors[b].add(a);
  }
  const base = graph.nodes.map(node => node.gyroidValue / 3);
  let values = base.slice();
  let converged = false;
  let maxDelta = null;
  const history = [];

  for (let iteration = 1; iteration <= config.maxIterations; iteration++) {
    const next = values.map((value, index) => {
      const adjacent = [...neighbors[index]];
      const neighborMean = adjacent.length
        ? adjacent.reduce((sum, neighbor) => sum + values[neighbor], 0) / adjacent.length
        : base[index];
      const target = 0.75 * neighborMean + 0.25 * base[index];
      return config.damping * value + (1 - config.damping) * target;
    });
    maxDelta = Math.max(...next.map((value, index) => Math.abs(value - values[index])));
    values = next;
    if (iteration === 1 || iteration % 10 === 0 || iteration === config.maxIterations || maxDelta <= config.tolerance) {
      history.push({ iteration, maxDelta: Number(maxDelta.toPrecision(12)) });
    }
    if (maxDelta <= config.tolerance) {
      converged = true;
      break;
    }
  }

  const pointStates = graph.nodes.map((node, index) => {
    const phase = (index * Math.PI * (3 - Math.sqrt(5)) + Math.PI / 7) % (2 * Math.PI);
    const folded = PHASE_OFFSETS.flatMap(offset => FOLD_SCALES.map(scale =>
      Number(foldCoordinate(node.normalizedCoordinates[['x', 'y', 'z'][FOLD_SCALES.indexOf(scale)]], scale, phase + offset).toFixed(10))
    ));
    const phaseChannels = PHASE_OFFSETS.flatMap(offset => [
      Number(Math.sin(phase + offset).toFixed(10)),
      Number(Math.cos(phase + offset).toFixed(10))
    ]);
    return Object.freeze({
      id: node.id,
      scalar: Number(values[index].toFixed(12)),
      phaseChannels: Object.freeze(phaseChannels),
      foldedCoordinates: Object.freeze(folded),
      neighborCount: neighbors[index].size
    });
  });
  const stateHash = hash(pointStates);
  const report = {
    schema: 'heavenzfire.azrael.36-point-recursive-field.report.v1',
    mode: 'FINITE_LOCAL_FIXED_POINT_SIMULATION',
    profile: { points: NODE_COUNT, strands: STRANDS, layers: LAYERS, phaseChannels: 3, foldingScales: FOLD_SCALES },
    topology: {
      nodes: graph.nodeCount, braidEdges: graph.braidEdgeCount,
      gyroidMeshEdges: graph.gyroidMeshEdgeCount, totalEdges: graph.edgeCount,
      graphSha256: graph.graphSha256
    },
    iteration: {
      strategy: 'bounded-synchronous-fixed-point-refinement',
      maxIterations: config.maxIterations,
      iterationsExecuted: history.at(-1).iteration,
      tolerance: config.tolerance,
      damping: config.damping,
      converged,
      finalMaxDelta: Number(maxDelta.toPrecision(12)),
      history
    },
    state: { pointCount: pointStates.length, sha256: stateHash, points: pointStates },
    execution: {
      networkRequests: 0, sensorReads: 0, subprocesses: 0,
      dispatchedTasks: 0, persistentWorkers: 0
    },
    limitations: [
      'Infinite recursion is not executed; this is a bounded iterative approximation with explicit termination.',
      'The gyroid scalar is a mathematical function evaluated at synthetic coordinates, not a measured physical field.',
      'Phase channels and folded coordinates are deterministic mathematical features, not physical phase synchronization or quantum states.',
      'The topology is a local graph model; edges do not represent live devices or physical connections.'
    ]
  };
  report.reportSha256 = hash(report);
  return Object.freeze(report);
}

module.exports = { NODE_COUNT, STRANDS, LAYERS, buildGeometry, makeProfileGraph, run36PointRecursiveField };
