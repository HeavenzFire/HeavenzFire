'use strict';

// Finite, deterministic swarm emulation. Logical roles compute metrics only.
// No network, sensors, subprocesses, arbitrary code execution, or external actions.

const crypto = require('node:crypto');
const { composeUnifiedField } = require('./field-composition.cjs');
const { planGyroidialMesh } = require('../tensor-gyroidial-topology.cjs');

const SWARM_ROLES = Object.freeze([
  'architect', 'planner', 'researcher', 'requirements',
  'designer', 'builder', 'integrator', 'test-engineer',
  'security-reviewer', 'adversarial-verifier', 'reliability-engineer',
  'performance-analyst', 'documentation', 'evidence-auditor',
  'release-manager', 'synthesis'
]);

function hash(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function makeTensorNodes(field) {
  return field.nodes.map((node, index) => ({
    id: node.id,
    cluster: 'azrael-72',
    role: 'local',
    position: node.normalizedCoordinates,
    tensor: {
      capabilities: [SWARM_ROLES[index % SWARM_ROLES.length], 'analyze', 'verify'],
      capacity: 2,
      load: index % 5 === 0 ? 1 : 0
    }
  }));
}

function initialPhase(index, count) {
  // Deterministic irrational-angle initialization; no physical phase claim.
  return (index * Math.PI * (3 - Math.sqrt(5)) + Math.PI / 7) % (2 * Math.PI);
}

function runPhaseCoupling(field, options = {}) {
  const steps = Number.isInteger(options.steps) ? clamp(options.steps, 1, 200) : 40;
  const coupling = Number.isFinite(options.coupling) ? clamp(options.coupling, 0, 0.5) : 0.12;
  const dt = 0.02;
  const nodes = field.nodes;
  const indexById = new Map(nodes.map((node, index) => [node.id, index]));
  const neighbors = nodes.map(() => new Set());
  for (const edge of field.edges) {
    const a = indexById.get(edge.from);
    const b = indexById.get(edge.to);
    if (a !== undefined && b !== undefined && a !== b) {
      neighbors[a].add(b);
      neighbors[b].add(a);
    }
  }
  let phases = nodes.map((_, index) => initialPhase(index, nodes.length));
  const initial = phases.slice();
  const history = [];
  for (let step = 0; step < steps; step++) {
    const next = phases.map((phase, i) => {
      const adjacent = [...neighbors[i]];
      if (!adjacent.length) return phase;
      const interaction = adjacent.reduce((sum, j) => sum + Math.sin(phases[j] - phase), 0) / adjacent.length;
      return (phase + dt * coupling * interaction + 2 * Math.PI) % (2 * Math.PI);
    });
    phases = next;
    if (step === 0 || step === Math.floor(steps / 2) || step === steps - 1) {
      const order = phases.reduce((acc, phase) => {
        acc.real += Math.cos(phase);
        acc.imag += Math.sin(phase);
        return acc;
      }, { real: 0, imag: 0 });
      history.push({
        step: step + 1,
        orderParameter: Number((Math.hypot(order.real, order.imag) / phases.length).toFixed(8))
      });
    }
  }
  const finalOrder = phases.reduce((acc, phase) => {
    acc.real += Math.cos(phase);
    acc.imag += Math.sin(phase);
    return acc;
  }, { real: 0, imag: 0 });
  const orderParameter = Math.hypot(finalOrder.real, finalOrder.imag) / phases.length;
  return Object.freeze({
    model: 'discrete-kuramoto-style-coupling',
    physicalInterpretation: false,
    steps,
    coupling,
    timeStep: dt,
    nodeCount: phases.length,
    initialPhases: Object.freeze(initial),
    finalPhases: Object.freeze(phases),
    orderParameter: Number(orderParameter.toFixed(8)),
    history: Object.freeze(history)
  });
}

function propagateSignal(field, options = {}) {
  const steps = Number.isInteger(options.steps) ? clamp(options.steps, 1, 100) : 20;
  const retention = Number.isFinite(options.retention) ? clamp(options.retention, 0, 1) : 0.72;
  const nodes = field.nodes;
  const indexById = new Map(nodes.map((node, index) => [node.id, index]));
  const neighbors = nodes.map(() => new Set());
  for (const edge of field.edges) {
    const a = indexById.get(edge.from);
    const b = indexById.get(edge.to);
    if (a !== undefined && b !== undefined && a !== b) {
      neighbors[a].add(b);
      neighbors[b].add(a);
    }
  }
  let signal = nodes.map((_, index) => index === 0 ? 1 : 0);
  const energyHistory = [];
  for (let step = 0; step < steps; step++) {
    const next = signal.map((value, i) => {
      const adjacent = [...neighbors[i]];
      const neighborMean = adjacent.length
        ? adjacent.reduce((sum, j) => sum + signal[j], 0) / adjacent.length
        : value;
      return retention * value + (1 - retention) * neighborMean;
    });
    signal = next;
    if (step === 0 || step === Math.floor(steps / 2) || step === steps - 1) {
      energyHistory.push({
        step: step + 1,
        l1Energy: Number(signal.reduce((sum, value) => sum + Math.abs(value), 0).toFixed(8)),
        peak: Number(Math.max(...signal).toFixed(8))
      });
    }
  }
  return Object.freeze({
    model: 'bounded-neighbor-diffusion',
    physicalInterpretation: false,
    steps,
    retention,
    sourceNode: nodes[0].id,
    nodeCount: signal.length,
    finalSignal: Object.freeze(signal),
    energyHistory: Object.freeze(energyHistory)
  });
}

function runLogicalSwarm(field, mesh, phase, signal) {
  const roles = SWARM_ROLES.map((role, index) => {
    const assigned = mesh.nodes.filter(node => node.tensor.capabilities.includes(role));
    const availableSlots = assigned.reduce((sum, node) => sum + node.tensor.capacity - node.tensor.load, 0);
    const meanConnectivity = assigned.length
      ? assigned.reduce((sum, node) => sum + node.connectivity, 0) / assigned.length : 0;
    const meanSignal = assigned.length
      ? assigned.reduce((sum, node) => sum + signal.finalSignal[field.nodes.findIndex(f => f.id === node.id)], 0) / assigned.length : 0;
    return Object.freeze({
      role,
      logicalWorkerId: 'worker-' + String(index + 1).padStart(2, '0'),
      assignedNodeCount: assigned.length,
      availableSlots,
      meanConnectivity: Number(meanConnectivity.toFixed(6)),
      meanSignal: Number(meanSignal.toFixed(8)),
      phaseOrderParameter: phase.orderParameter,
      status: 'completed',
      operation: 'compute_metrics_only'
    });
  });
  return Object.freeze(roles);
}

function runTensorPhaseBraidSwarm(options = {}) {
  const field = composeUnifiedField({ strands: 3 });
  const tensorNodes = makeTensorNodes(field);
  const mesh = planGyroidialMesh(tensorNodes, {
    maxNeighbors: 3,
    maxDistance: 0.55,
    surfaceTolerance: 1.2
  });
  const phase = runPhaseCoupling(field, options.phase || {});
  const signal = propagateSignal(field, options.signal || {});
  const roles = runLogicalSwarm(field, mesh, phase, signal);
  const graphHash = hash({
    nodes: field.nodes.map(node => ({ id: node.id, geometry: node.geometry, braid: node.braid })),
    edges: field.edges
  });
  const summary = {
    schema: 'heavenzfire.tensor-phase-braid-swarm.v1',
    mode: 'FINITE_LOCAL_SIMULATION',
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    topology: {
      nodeCount: field.nodeCount,
      composedEdgeCount: field.edgeCount,
      gyroidMeshEdgeCount: mesh.edgeCount,
      strands: 3,
      layers: 24,
      roles: roles.length,
      graphSha256: graphHash
    },
    phase: {
      model: phase.model,
      steps: phase.steps,
      coupling: phase.coupling,
      orderParameter: phase.orderParameter,
      history: phase.history
    },
    signal: {
      model: signal.model,
      steps: signal.steps,
      retention: signal.retention,
      sourceNode: signal.sourceNode,
      finalL1Energy: signal.energyHistory.at(-1).l1Energy,
      history: signal.energyHistory
    },
    swarm: {
      logicalWorkers: roles.length,
      completed: roles.filter(role => role.status === 'completed').length,
      failed: 0,
      externalActions: 0,
      networkRequests: 0,
      sensorReads: 0,
      arbitraryCodeExecution: 0,
      roles
    },
    resourcePolicy: {
      maxLogicalWorkers: 16,
      executionConcurrency: 1,
      inferenceCalls: 0,
      subprocesses: 0,
      networkAccess: false
    },
    interpretation: 'Finite deterministic computational emulation. Metrics describe this simulation only; they do not demonstrate physical phase synchronization, external intelligence, entities, or real-world effects.'
  };
  summary.reportSha256 = hash(summary);
  return Object.freeze(summary);
}

module.exports = {
  SWARM_ROLES,
  runPhaseCoupling,
  propagateSignal,
  runTensorPhaseBraidSwarm
};
