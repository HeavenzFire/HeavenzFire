'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createSimulation, stepSimulation, setNodeAvailability,
  runSimulation, buildTwoDomainTopology
} = require('./phase-lock-144.cjs');

test('builds exactly 144 roles in two connected 72-role domains', () => {
  const graph = buildTwoDomainTopology({ bridgeCount: 72 });
  assert.equal(graph.length, 144);
  assert.equal(graph.every(neighbors => neighbors.length > 0), true);
  for (let i = 0; i < 144; i++) {
    for (const j of graph[i]) assert.ok(graph[j].includes(i), 'adjacency must be symmetric');
  }
  assert.equal(graph[0].filter(j => j >= 72).length, 1);
  assert.equal(graph[72].filter(j => j < 72).length, 1);
});

test('same seed and parameters produce identical trajectories', () => {
  const a = createSimulation({ seed: 369, bridgeCount: 72 });
  const b = createSimulation({ seed: 369, bridgeCount: 72 });
  for (let i = 0; i < 25; i++) {
    const ma = stepSimulation(a);
    const mb = stepSimulation(b);
    assert.deepEqual(ma, mb);
  }
  assert.deepEqual(a.phases, b.phases);
});

test('phase model converges for identical natural frequencies', () => {
  const result = runSimulation({
    seed: 144,
    coupling: 4,
    dt: 0.04,
    bridgeCount: 72,
    maxSteps: 3000,
    coherenceThreshold: 0.98,
    maxPhaseError: 0.25
  });
  assert.equal(result.parameters.nodeCount, 144);
  assert.deepEqual(result.parameters.domainSizes, [72, 72]);
  assert.equal(result.result.converged, true, JSON.stringify(result.result));
  assert.ok(result.result.convergenceStep > 0);
  assert.ok(result.result.coherence >= 0.98);
  assert.ok(result.result.maxPhaseError <= 0.25);
  assert.equal(result.model, 'classical-discrete-phase-coupling');
});

test('inactive nodes are excluded from metrics and can rejoin', () => {
  const sim = createSimulation({ seed: 7, bridgeCount: 72, coupling: 4 });
  for (let i = 0; i < 300; i++) stepSimulation(sim);
  const offline = Array.from({ length: 18 }, (_, i) => i);
  const during = setNodeAvailability(sim, offline, false);
  assert.equal(during.activeCount, 126);
  for (let i = 0; i < 300; i++) stepSimulation(sim);
  const restored = setNodeAvailability(sim, offline, true);
  assert.equal(restored.activeCount, 144);
  for (let i = 0; i < 2200; i++) stepSimulation(sim);
  const final = require('./phase-lock-144.cjs').circularMetrics(sim.phases, sim.active);
  assert.ok(final.coherence >= 0.98, JSON.stringify(final));
  assert.ok(final.maxPhaseError <= 0.25, JSON.stringify(final));
});

test('rejects invalid topology and node identifiers', () => {
  assert.throws(() => buildTwoDomainTopology({ nodeCount: 12 }), /model_requires_144_nodes/);
  const sim = createSimulation();
  assert.throws(() => setNodeAvailability(sim, [144], false), /invalid_node_id/);
});
