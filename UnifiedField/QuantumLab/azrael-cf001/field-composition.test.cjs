'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { composeUnifiedField } = require('./field-composition.cjs');

test('composition unifies 72 geometry points with braid and gyroid metadata', () => {
  const field = composeUnifiedField();
  assert.equal(field.nodeCount, 72);
  assert.equal(field.components.geometry, '72-point Fibonacci sphere');
  assert.equal(field.validation.nodeIdsUnique, true);
  assert.equal(field.validation.allEdgesResolve, true);
  assert.equal(field.validation.noSelfLoops, true);
  assert.equal(field.validation.allNodesHaveGeometry, true);
  assert.equal(field.validation.allNodesHaveGyroidValue, true);
});

test('composed graph has expected 3-strand braid connectivity', () => {
  const field = composeUnifiedField();
  assert.equal(field.edges.filter(edge => edge.kind === 'longitudinal-strand').length, 69);
  assert.equal(field.edges.filter(edge => edge.kind === 'transverse-layer-coupling').length, 72);
  assert.equal(field.edgeCount, 141);
});

test('composition is deterministic', () => {
  assert.deepEqual(composeUnifiedField(), composeUnifiedField());
});

test('custom strand count remains bounded and valid', () => {
  const field = composeUnifiedField({ strands: 4 });
  assert.equal(field.nodeCount, 72);
  assert.equal(field.edges.filter(edge => edge.kind === 'longitudinal-strand').length, 68);
});

test('simulation boundary explicitly excludes external actions', () => {
  const field = composeUnifiedField();
  assert.equal(field.mode, 'SIMULATION_PLAN_ONLY');
  assert.equal(field.boundaries.sensorAccess, false);
  assert.equal(field.boundaries.networkAccess, false);
  assert.equal(field.boundaries.taskDispatch, false);
  assert.equal(field.boundaries.physicalContainment, false);
  assert.equal(field.boundaries.externalEntityDetection, false);
});
