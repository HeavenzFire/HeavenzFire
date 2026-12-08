'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildBraidedTopology, permutationCycles } = require('./braid-topology.cjs');

test('72-node default braid has 3 strands and 24 layers', () => {
  const plan = buildBraidedTopology();
  assert.equal(plan.nodeCount, 72);
  assert.equal(plan.strands, 3);
  assert.equal(plan.layers, 24);
  assert.equal(plan.nodes.length, 72);
  assert.equal(plan.crossings.length, 23);
});

test('braid plan is deterministic', () => {
  assert.deepEqual(buildBraidedTopology(), buildBraidedTopology());
});

test('all edges reference existing nodes and avoid self loops', () => {
  const plan = buildBraidedTopology();
  const ids = new Set(plan.nodes.map(node => node.id));
  for (const edge of plan.edges) {
    assert.ok(ids.has(edge.from));
    assert.ok(ids.has(edge.to));
    assert.notEqual(edge.from, edge.to);
  }
});

test('each strand has one longitudinal edge per inter-layer transition', () => {
  const plan = buildBraidedTopology();
  const edges = plan.edges.filter(edge => edge.kind === 'longitudinal-strand');
  assert.equal(edges.length, 3 * 23);
  for (let strand = 0; strand < 3; strand++) {
    assert.equal(edges.filter(edge => edge.strand === strand).length, 23);
  }
});

test('transverse coupling closes a directed cycle in every layer', () => {
  const plan = buildBraidedTopology();
  const edges = plan.edges.filter(edge => edge.kind === 'transverse-layer-coupling');
  assert.equal(edges.length, 72);
  for (let layer = 0; layer < 24; layer++) {
    assert.equal(edges.filter(edge => edge.from.startsWith('braid-' + String(layer + 1).padStart(2, '0') + '-')).length, 3);
  }
});

test('crossing word validates signed generators', () => {
  assert.throws(() => buildBraidedTopology({ crossingWord: [0, ...Array(22).fill(1)] }), /crossingWord/);
  assert.throws(() => buildBraidedTopology({ crossingWord: [3, ...Array(22).fill(1)] }), /crossingWord/);
  assert.throws(() => buildBraidedTopology({ nodeCount: 71 }), /divisible/);
});

test('permutation cycle decomposition covers every strand once', () => {
  const permutation = [1, 2, 0, 4, 3];
  const cycles = permutationCycles(permutation);
  assert.equal(cycles.length, 2);
  assert.deepEqual(cycles.flat().sort((a, b) => a - b), [0, 1, 2, 3, 4]);
});

test('plan explicitly declares simulation-only boundaries', () => {
  const plan = buildBraidedTopology();
  assert.equal(plan.mode, 'SIMULATION_PLAN_ONLY');
  assert.equal(plan.guarantees.noNetworkOperations, true);
  assert.equal(plan.guarantees.noExternalEntityInteraction, true);
  assert.ok(plan.limitations.some(value => value.includes('not a physical containment field')));
});
