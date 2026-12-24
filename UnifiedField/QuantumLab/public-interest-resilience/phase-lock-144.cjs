'use strict';

// Deterministic, discrete-time phase-coordination model for 144 logical roles.
// This is a classical simulation, not a live-agent or physical-oscillator monitor.

function makeRng(seed = 1) {
  let state = (Number(seed) >>> 0) || 1;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function wrapPhase(value) {
  const tau = 2 * Math.PI;
  return ((value % tau) + tau) % tau;
}

function signedPhaseError(value, reference) {
  const tau = 2 * Math.PI;
  return ((value - reference + Math.PI) % tau + tau) % tau - Math.PI;
}

function circularMetrics(phases, active) {
  let x = 0;
  let y = 0;
  let count = 0;
  for (let i = 0; i < phases.length; i++) {
    if (!active[i]) continue;
    x += Math.cos(phases[i]);
    y += Math.sin(phases[i]);
    count++;
  }
  if (!count) return { activeCount: 0, coherence: 0, meanPhase: null, maxPhaseError: null, rmsPhaseError: null };
  const meanPhase = wrapPhase(Math.atan2(y, x));
  let squared = 0;
  let max = 0;
  for (let i = 0; i < phases.length; i++) {
    if (!active[i]) continue;
    const error = Math.abs(signedPhaseError(phases[i], meanPhase));
    squared += error * error;
    if (error > max) max = error;
  }
  return {
    activeCount: count,
    coherence: Math.hypot(x, y) / count,
    meanPhase,
    maxPhaseError: max,
    rmsPhaseError: Math.sqrt(squared / count)
  };
}

function buildTwoDomainTopology(options = {}) {
  const nodeCount = options.nodeCount ?? 144;
  const domainCount = options.domainCount ?? 2;
  const bridgeCount = options.bridgeCount ?? 72;
  if (nodeCount !== 144 || domainCount !== 2) throw new RangeError('model_requires_144_nodes_and_two_domains');
  if (!Number.isInteger(bridgeCount) || bridgeCount < 1 || bridgeCount > 72) throw new RangeError('bridgeCount_must_be_1_to_72');

  const adjacency = Array.from({ length: nodeCount }, () => new Set());
  const domainSize = nodeCount / domainCount;
  // Dense intra-domain coordination gives each domain a well-defined local reference.
  for (let start = 0; start < nodeCount; start += domainSize) {
    for (let i = start; i < start + domainSize; i++) {
      for (let j = i + 1; j < start + domainSize; j++) {
        adjacency[i].add(j);
        adjacency[j].add(i);
      }
    }
  }
  // Deterministic, evenly distributed bridges join the two domains.
  for (let k = 0; k < bridgeCount; k++) {
    const left = Math.floor(k * domainSize / bridgeCount);
    const right = domainSize + Math.floor(k * domainSize / bridgeCount);
    adjacency[left].add(right);
    adjacency[right].add(left);
  }
  return adjacency.map(neighbors => [...neighbors].sort((a, b) => a - b));
}

function createSimulation(options = {}) {
  const nodeCount = 144;
  const seed = options.seed ?? 144;
  const rng = makeRng(seed);
  const coupling = options.coupling ?? 4;
  const dt = options.dt ?? 0.04;
  const bridgeCount = options.bridgeCount ?? 72;
  const phases = Array.from({ length: nodeCount }, () => rng() * 2 * Math.PI);
  const frequencies = Array.from({ length: nodeCount }, () => (rng() - 0.5) * (options.frequencySpread ?? 0));
  const active = Array(nodeCount).fill(true);
  const adjacency = buildTwoDomainTopology({ bridgeCount });
  if (!(coupling > 0) || !(dt > 0) || dt > 0.1) throw new RangeError('coupling_must_be_positive_and_dt_at_most_0.1');
  return { nodeCount, seed, coupling, dt, bridgeCount, phases, frequencies, active, adjacency, stepCount: 0, messageCount: 0 };
}

function stepSimulation(sim) {
  const next = sim.phases.slice();
  let messages = 0;
  for (let i = 0; i < sim.nodeCount; i++) {
    if (!sim.active[i]) continue;
    const neighbors = sim.adjacency[i].filter(j => sim.active[j]);
    if (!neighbors.length) {
      next[i] = wrapPhase(sim.phases[i] + sim.dt * sim.frequencies[i]);
      continue;
    }
    let influence = 0;
    for (const j of neighbors) {
      influence += Math.sin(sim.phases[j] - sim.phases[i]);
      messages++;
    }
    const meanInfluence = influence / neighbors.length;
    next[i] = wrapPhase(sim.phases[i] + sim.dt * (sim.frequencies[i] + sim.coupling * meanInfluence));
  }
  sim.phases = next;
  sim.stepCount++;
  sim.messageCount += messages;
  return { step: sim.stepCount, messages, ...circularMetrics(sim.phases, sim.active) };
}

function setNodeAvailability(sim, nodeIds, available) {
  if (!Array.isArray(nodeIds) || typeof available !== 'boolean') throw new TypeError('nodeIds_array_and_boolean_availability_required');
  for (const id of nodeIds) {
    if (!Number.isInteger(id) || id < 0 || id >= sim.nodeCount) throw new RangeError('invalid_node_id:' + id);
    sim.active[id] = available;
  }
  return circularMetrics(sim.phases, sim.active);
}

function runSimulation(options = {}) {
  const sim = createSimulation(options);
  const maxSteps = options.maxSteps ?? 3000;
  const threshold = options.coherenceThreshold ?? 0.98;
  const maxErrorThreshold = options.maxPhaseError ?? 0.25;
  const sampleEvery = options.sampleEvery ?? 20;
  const stopOnConvergence = options.stopOnConvergence ?? true;
  if (!Number.isInteger(maxSteps) || maxSteps < 1) throw new RangeError('maxSteps_must_be_positive_integer');
  if (!(threshold > 0 && threshold <= 1) || !(maxErrorThreshold > 0)) throw new RangeError('invalid_convergence_threshold');

  const history = [];
  let convergenceStep = null;
  for (let i = 0; i < maxSteps; i++) {
    const metrics = stepSimulation(sim);
    if (metrics.step === 1 || metrics.step % sampleEvery === 0 || metrics.step === maxSteps) history.push(metrics);
    if (convergenceStep === null && metrics.coherence >= threshold && metrics.maxPhaseError <= maxErrorThreshold) {
      convergenceStep = metrics.step;
      if (stopOnConvergence) break;
    }
  }
  const final = circularMetrics(sim.phases, sim.active);
  return {
    model: 'classical-discrete-phase-coupling',
    interpretation: '144 logical roles; two 72-role domains; simulated shared phase coordination',
    seed: sim.seed,
    parameters: { nodeCount: sim.nodeCount, domainSizes: [72, 72], coupling: sim.coupling, dt: sim.dt, bridgeCount: sim.bridgeCount, maxSteps, coherenceThreshold: threshold, maxPhaseError: maxErrorThreshold },
    result: { ...final, convergenceStep, converged: convergenceStep !== null, stepsExecuted: sim.stepCount, simulatedDirectedMessages: sim.messageCount },
    history
  };
}

module.exports = {
  makeRng, wrapPhase, signedPhaseError, circularMetrics,
  buildTwoDomainTopology, createSimulation, stepSimulation,
  setNodeAvailability, runSimulation
};
