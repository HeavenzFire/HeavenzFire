'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTopology, createEngine, embedTask, gyroidValue, torusDistance, torusDistanceUnit, wrap01 } = require('./gtie-engine.cjs');
test('unit torus coordinates wrap and use shortest periodic distance', () => {
  assert.equal(wrap01(1.25), 0.25);
  assert.ok(Math.abs(torusDistance({ u: 0.99, v: 0, w: 0 }, { u: 0.01, v: 0, w: 0 }) - 0.02) < 1e-10);
});
test('unit-torus fast path matches wrapped distance for normalized points', () => {
  const points = [
    [{ u: 0.99, v: 0.01, w: 0.5 }, { u: 0.01, v: 0.99, w: 0.5 }],
    [{ u: 0, v: 0.25, w: 0.75 }, { u: 0.5, v: 0.75, w: 0.25 }],
    [{ u: 0.123456, v: 0.654321, w: 0.999999 }, { u: 0.876543, v: 0.345678, w: 0.000001 }]
  ];
  for (const [a, b] of points) {
    assert.ok(Math.abs(torusDistance(a, b) - torusDistanceUnit(a, b)) < 1e-12);
  }
});

test('gyroid implicit field is finite and periodic', () => {
  const p = { u: 0.123, v: 0.456, w: 0.789 };
  assert.ok(Number.isFinite(gyroidValue(p)));
  assert.ok(Math.abs(gyroidValue(p) - gyroidValue({ u: p.u + 1, v: p.v - 2, w: p.w + 3 })) < 1e-10);
});
test('task embedding is deterministic and bounded', () => {
  const a = embedTask('same task');
  assert.deepEqual(a, embedTask('same task'));
  for (const value of Object.values(a)) assert.ok(value >= 0 && value < 1);
});
test('topology creates connected neighbor references with surface scores', () => {
  const nodes = buildTopology(16, 4), ids = new Set(nodes.map(node => node.id));
  assert.equal(nodes.length, 16);
  for (const node of nodes) {
    assert.equal(node.neighbors.length, 4);
    assert.ok(node.neighbors.every(id => ids.has(id) && id !== node.id));
    assert.ok(node.gyroidResidual >= 0);
  }
  const reachable = new Set([nodes[0].id]); let changed = true;
  while (changed) {
    changed = false;
    for (const node of nodes) if (reachable.has(node.id)) for (const id of node.neighbors) {
      if (!reachable.has(id)) { reachable.add(id); changed = true; }
    }
  }
  assert.equal(reachable.size, 16, 'topology must be connected');
});
test('route is deterministic and returns a valid lane and graph path', () => {
  const engine = createEngine({ topologySize: 16 });
  const first = engine.route('validate the local inference pipeline');
  assert.deepEqual(first, engine.route('validate the local inference pipeline'));
  assert.match(first.lane, /^lane-\d{2}$/);
  assert.ok(first.graphPath.length >= 1);
  assert.equal(first.algorithm, 'gtie-gyroid-torus-v1');
});
test('load-aware routing can avoid a heavily loaded lane', () => {
  const engine = createEngine({ topologySize: 16 }), task = 'load balancing acceptance case';
  const initial = engine.route(task);
  const loaded = engine.route(task, { loadProvider: id => id === initial.lane ? 1 : 0 });
  assert.notEqual(loaded.lane, initial.lane);
  assert.equal(loaded.observedLoad, 0);
});
test('invalid topology sizes and empty tasks are rejected', () => {
  assert.throws(() => buildTopology(1), /topology_size/);
  assert.throws(() => createEngine().route(' '), /task_must_be_non_empty/);
});
