'use strict';

// Deterministic, plan-only gyroid-informed mesh planner.
// This computes topology proposals and task-candidate rankings; it performs no I/O,
// network calls, worker registration, task dispatch, or automatic replication.

const { validateNodes } = require('./uf-topology.cjs');

const TAU = Math.PI * 2;
const DEFAULTS = Object.freeze({
  maxNeighbors: 3,
  maxDistance: 0.55,
  surfaceTolerance: 0.9,
  spatialWeight: 0.6,
  surfaceWeight: 0.4
});

function finiteUnit(value) {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

function gyroidField(position) {
  const x = position.x * TAU;
  const y = position.y * TAU;
  const z = position.z * TAU;
  return Math.sin(x) * Math.cos(y) +
    Math.sin(y) * Math.cos(z) +
    Math.sin(z) * Math.cos(x);
}

function wrappedDelta(a, b) {
  const delta = Math.abs(a - b);
  return Math.min(delta, 1 - delta);
}

function toroidalDistance(a, b) {
  const dx = wrappedDelta(a.x, b.x);
  const dy = wrappedDelta(a.y, b.y);
  const dz = wrappedDelta(a.z, b.z);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function validateTensorNodes(nodes) {
  validateNodes(nodes);
  for (const node of nodes) {
    const p = node.position;
    if (!p || !finiteUnit(p.x) || !finiteUnit(p.y) || !finiteUnit(p.z)) {
      throw new TypeError('each node requires normalized position coordinates x, y, z in [0,1]: ' + node.id);
    }
    const tensor = node.tensor;
    if (!tensor || !Array.isArray(tensor.capabilities) ||
        tensor.capabilities.some(value => typeof value !== 'string' || !value.trim()) ||
        new Set(tensor.capabilities).size !== tensor.capabilities.length) {
      throw new TypeError('each node requires unique tensor.capabilities: ' + node.id);
    }
    if (!Number.isInteger(tensor.capacity) || tensor.capacity < 1 ||
        !Number.isInteger(tensor.load) || tensor.load < 0 || tensor.load > tensor.capacity) {
      throw new RangeError('tensor capacity/load must be integers with 0 <= load <= capacity: ' + node.id);
    }
  }
}

function normalizeOptions(options) {
  const result = { ...DEFAULTS, ...options };
  if (!Number.isInteger(result.maxNeighbors) || result.maxNeighbors < 1 || result.maxNeighbors > 16) {
    throw new RangeError('maxNeighbors must be an integer from 1 to 16');
  }
  if (!Number.isFinite(result.maxDistance) || result.maxDistance <= 0 || result.maxDistance > Math.sqrt(3) / 2) {
    throw new RangeError('maxDistance must be greater than 0 and at most sqrt(3)/2');
  }
  if (!Number.isFinite(result.surfaceTolerance) || result.surfaceTolerance <= 0 || result.surfaceTolerance > 1.5) {
    throw new RangeError('surfaceTolerance must be in (0, 1.5]');
  }
  if (!Number.isFinite(result.spatialWeight) || result.spatialWeight < 0 ||
      !Number.isFinite(result.surfaceWeight) || result.surfaceWeight < 0 ||
      result.spatialWeight + result.surfaceWeight === 0) {
    throw new RangeError('affinity weights must be non-negative and not both zero');
  }
  const total = result.spatialWeight + result.surfaceWeight;
  result.spatialWeight /= total;
  result.surfaceWeight /= total;
  return result;
}

function planGyroidialMesh(nodes, options = {}) {
  validateTensorNodes(nodes);
  const config = normalizeOptions(options);
  const ordered = nodes.map(node => ({
    id: node.id,
    cluster: node.cluster,
    role: node.role,
    position: { x: node.position.x, y: node.position.y, z: node.position.z },
    tensor: {
      capabilities: [...node.tensor.capabilities].sort(),
      capacity: node.tensor.capacity,
      load: node.tensor.load
    }
  })).sort((a, b) => a.id.localeCompare(b.id));

  const fields = new Map(ordered.map(node => [node.id, gyroidField(node.position)]));
  const edges = [];
  const outDegree = Object.fromEntries(ordered.map(node => [node.id, 0]));

  for (const node of ordered) {
    const candidates = ordered.filter(other => other.id !== node.id).map(other => {
      const distance = toroidalDistance(node.position, other.position);
      const surfaceResidual = (Math.abs(fields.get(node.id)) + Math.abs(fields.get(other.id))) / 2;
      const spatialAffinity = Math.max(0, 1 - distance / config.maxDistance);
      const surfaceAffinity = Math.max(0, 1 - surfaceResidual / config.surfaceTolerance);
      const affinity = config.spatialWeight * spatialAffinity + config.surfaceWeight * surfaceAffinity;
      return { to: other.id, distance, surfaceResidual, affinity };
    }).filter(candidate => candidate.distance <= config.maxDistance && candidate.affinity > 0)
      .sort((a, b) => b.affinity - a.affinity || a.distance - b.distance || a.to.localeCompare(b.to));

    for (const candidate of candidates.slice(0, config.maxNeighbors)) {
      edges.push({
        from: node.id,
        to: candidate.to,
        distance: Number(candidate.distance.toFixed(8)),
        surfaceResidual: Number(candidate.surfaceResidual.toFixed(8)),
        affinity: Number(candidate.affinity.toFixed(8))
      });
      outDegree[node.id]++;
    }
  }

  const degreeMax = Math.max(1, ...Object.values(outDegree));
  const nodesOut = ordered.map(node => ({
    ...node,
    gyroidFieldValue: Number(fields.get(node.id).toFixed(8)),
    outDegree: outDegree[node.id],
    utilization: Number((node.tensor.load / node.tensor.capacity).toFixed(6)),
    connectivity: Number((outDegree[node.id] / degreeMax).toFixed(6))
  }));

  return {
    schema: 'heavenzfire.tensor-gyroidial-mesh.v1',
    mode: 'PLAN_ONLY',
    geometry: 'periodic-gyroid-implicit-field',
    field: 'sin(2πx)cos(2πy) + sin(2πy)cos(2πz) + sin(2πz)cos(2πx)',
    options: config,
    nodeCount: nodesOut.length,
    edgeCount: edges.length,
    nodes: nodesOut,
    edges,
    guarantees: {
      deterministicOrdering: true,
      boundedOutDegree: true,
      noNetworkOperations: true,
      noTaskDispatch: true,
      noAutomaticReplication: true,
      requiresDeploymentApproval: true
    },
    limitations: [
      'This is a discrete gyroid-informed proximity graph, not a continuous physical network.',
      'Coordinates are normalized design coordinates, not measured device locations.',
      'An edge is a proposed relationship, not a verified live connection.',
      'Tensor capacity and load are caller-supplied metadata, not live resource telemetry.',
      'Affinity scores are heuristics and require benchmark comparison against baseline graph planners.'
    ]
  };
}

function rankTaskCandidates(task, plan) {
  if (!task || typeof task !== 'object' || Array.isArray(task) ||
      !Array.isArray(task.requiredCapabilities) ||
      task.requiredCapabilities.some(value => typeof value !== 'string' || !value.trim()) ||
      new Set(task.requiredCapabilities).size !== task.requiredCapabilities.length) {
    throw new TypeError('task.requiredCapabilities must be a unique string array');
  }
  if (!plan || plan.schema !== 'heavenzfire.tensor-gyroidial-mesh.v1' || !Array.isArray(plan.nodes)) {
    throw new TypeError('a valid gyroidial mesh plan is required');
  }
  const required = new Set(task.requiredCapabilities);
  return plan.nodes.filter(node =>
    node.tensor.load < node.tensor.capacity &&
    [...required].every(capability => node.tensor.capabilities.includes(capability))
  ).map(node => {
    const available = node.tensor.capacity - node.tensor.load;
    const headroom = available / node.tensor.capacity;
    const score = 0.8 * headroom + 0.2 * node.connectivity;
    return {
      nodeId: node.id,
      score: Number(score.toFixed(6)),
      availableSlots: available,
      utilization: node.utilization,
      connectivity: node.connectivity,
      matchedCapabilities: [...required].sort()
    };
  }).sort((a, b) => b.score - a.score || b.availableSlots - a.availableSlots || a.nodeId.localeCompare(b.nodeId));
}

module.exports = {
  DEFAULTS,
  gyroidField,
  toroidalDistance,
  validateTensorNodes,
  planGyroidialMesh,
  rankTaskCandidates
};
