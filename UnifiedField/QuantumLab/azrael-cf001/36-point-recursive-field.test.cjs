'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  NODE_COUNT, STRANDS, LAYERS, buildGeometry, makeProfileGraph, run36PointRecursiveField
} = require('./36-point-recursive-field.cjs');

test('profile is exactly 36 points arranged as 3 strands by 12 layers', () => {
  assert.equal(NODE_COUNT, 36);
  assert.equal(STRANDS, 3);
  assert.equal(LAYERS, 12);
  assert.equal(buildGeometry().length, 36);
  assert.equal(new Set(buildGeometry().map(point => point.id)).size, 36);
});

test('all 36 coordinates are finite, normalized, and deterministic', () => {
  const a = buildGeometry();
  const b = buildGeometry();
  assert.deepEqual(a, b);
  for (const point of a) {
    for (const value of Object.values(point.normalized)) {
      assert.ok(Number.isFinite(value) && value >= 0 && value <= 1);
    }
  }
});

test('graph topology resolves every edge without self loops', () => {
  const graph = makeProfileGraph();
  const ids = new Set(graph.nodes.map(node => node.id));
  assert.equal(graph.nodeCount, 36);
  assert.ok(graph.braidEdgeCount > 0);
  assert.ok(graph.gyroidMeshEdgeCount > 0);
  assert.ok(graph.edges.every(edge => ids.has(edge.from) && ids.has(edge.to) && edge.from !== edge.to));
  assert.equal(graph.boundaries.networkAccess, false);
});

test('fixed-point refinement is deterministic and bounded', () => {
  const a = run36PointRecursiveField();
  const b = run36PointRecursiveField();
  assert.deepEqual(a, b);
  assert.equal(a.state.pointCount, 36);
  assert.ok(a.iteration.iterationsExecuted <= 160);
  assert.ok(a.state.points.every(point => Number.isFinite(point.scalar)));
  assert.match(a.reportSha256, /^[a-f0-9]{64}$/);
});

test('iteration converges under default stable parameters', () => {
  const report = run36PointRecursiveField();
  assert.equal(report.iteration.converged, true);
  assert.ok(report.iteration.finalMaxDelta <= report.iteration.tolerance);
});

test('iteration cap is honored when convergence is not reached', () => {
  const report = run36PointRecursiveField({ maxIterations: 1, tolerance: 1e-12 });
  assert.equal(report.iteration.iterationsExecuted, 1);
  assert.equal(report.iteration.converged, false);
});

test('invalid resource and numeric settings fail closed', () => {
  assert.throws(() => run36PointRecursiveField({ maxIterations: 9999 }), /maxIterations/);
  assert.throws(() => run36PointRecursiveField({ maxIterations: 0 }), /maxIterations/);
  assert.throws(() => run36PointRecursiveField({ tolerance: 0 }), /tolerance/);
  assert.throws(() => run36PointRecursiveField({ damping: 0.01 }), /damping/);
});

test('36-point profile has no external execution capabilities', () => {
  const report = run36PointRecursiveField();
  assert.deepEqual(report.execution, {
    networkRequests: 0, sensorReads: 0, subprocesses: 0,
    dispatchedTasks: 0, persistentWorkers: 0
  });
  assert.equal(report.topology.nodes, 36);
  assert.equal(report.profile.points, 36);
});
