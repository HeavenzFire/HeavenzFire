'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeProfileGraph } = require('./36-point-recursive-field.cjs');
const { comparators, solve, runComparativeBenchmark } = require('./topology-comparison.cjs');

test('comparison uses equal 36-node inputs and three explicit graph topologies', () => {
  const graph = makeProfileGraph();
  const candidates = comparators(graph);
  assert.equal(candidates.length, 3);
  assert.deepEqual(candidates.map(c => c.edges.length), [177, 36, 630]);
  for (const c of candidates) assert.ok(c.edges.every(e => graph.nodes.some(n => n.id === e.from) && graph.nodes.some(n => n.id === e.to)));
});

test('solver is deterministic for fixed graph and parameters', () => {
  const graph = makeProfileGraph();
  const c = comparators(graph)[0];
  const a = solve(graph.nodes, c.edges);
  const b = solve(graph.nodes, c.edges);
  assert.equal(a.stateSha256, b.stateSha256);
  assert.equal(a.iterations, b.iterations);
  assert.equal(a.converged, b.converged);
});

test('benchmark produces hashable, bounded evidence for every comparator', () => {
  const report = runComparativeBenchmark({ trials: 3, warmups: 0 });
  assert.equal(report.candidates.length, 3);
  assert.ok(report.candidates.every(c => Number.isFinite(c.timing.medianMs) && c.timing.medianMs >= 0));
  assert.ok(report.candidates.every(c => c.converged === true));
  assert.equal(report.workload.sameSolverAndInitialState, true);
  assert.ok(report.interpretation.doesNotEstablish.includes('quantum advantage'));
});

test('benchmark rejects unbounded trial settings', () => {
  assert.throws(() => runComparativeBenchmark({ trials: 100 }), /trials must be/);
});
