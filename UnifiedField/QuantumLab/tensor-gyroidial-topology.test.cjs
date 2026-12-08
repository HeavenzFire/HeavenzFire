'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  gyroidField,
  toroidalDistance,
  planGyroidialMesh,
  rankTaskCandidates
} = require('./tensor-gyroidial-topology.cjs');

const nodes = [
  { id: 'node-a', cluster: 'local', role: 'gateway', position: { x: 0.02, y: 0.2, z: 0.4 }, tensor: { capabilities: ['reasoning', 'text'], capacity: 4, load: 1 } },
  { id: 'node-b', cluster: 'local', role: 'local', position: { x: 0.98, y: 0.2, z: 0.4 }, tensor: { capabilities: ['text'], capacity: 2, load: 0 } },
  { id: 'node-c', cluster: 'local', role: 'observer', position: { x: 0.25, y: 0.25, z: 0.25 }, tensor: { capabilities: ['vision'], capacity: 1, load: 1 } },
  { id: 'node-d', cluster: 'lab', role: 'local', position: { x: 0.08, y: 0.24, z: 0.42 }, tensor: { capabilities: ['reasoning', 'text'], capacity: 8, load: 2 } }
];

test('gyroid field is deterministic and finite for normalized coordinates', () => {
  const value = gyroidField({ x: 0.1, y: 0.2, z: 0.3 });
  assert.equal(value, gyroidField({ x: 0.1, y: 0.2, z: 0.3 }));
  assert.ok(Number.isFinite(value));
});

test('periodic distance wraps across unit-cell boundaries', () => {
  assert.ok(toroidalDistance(nodes[0].position, nodes[1].position) < 0.05);
});

test('mesh plan is deterministic independent of input ordering', () => {
  assert.deepEqual(planGyroidialMesh(nodes), planGyroidialMesh([...nodes].reverse()));
});

test('mesh is plan-only and states its non-execution guarantees', () => {
  const plan = planGyroidialMesh(nodes);
  assert.equal(plan.mode, 'PLAN_ONLY');
  assert.equal(plan.guarantees.noNetworkOperations, true);
  assert.equal(plan.guarantees.noTaskDispatch, true);
  assert.equal(plan.guarantees.noAutomaticReplication, true);
  assert.ok(plan.limitations.some(value => value.includes('not a verified live connection')));
});

test('every edge references known nodes and has a bounded score', () => {
  const plan = planGyroidialMesh(nodes, { maxNeighbors: 2 });
  const ids = new Set(plan.nodes.map(node => node.id));
  for (const edge of plan.edges) {
    assert.ok(ids.has(edge.from) && ids.has(edge.to));
    assert.notEqual(edge.from, edge.to);
    assert.ok(edge.affinity > 0 && edge.affinity <= 1);
    assert.ok(edge.distance >= 0);
  }
  for (const node of plan.nodes) assert.ok(node.outDegree <= 2);
});

test('tensor capability and capacity metadata is retained without mutation', () => {
  const before = structuredClone(nodes);
  const plan = planGyroidialMesh(nodes);
  assert.deepEqual(nodes, before);
  assert.deepEqual(plan.nodes.find(node => node.id === 'node-a').tensor.capabilities, ['reasoning', 'text']);
});

test('invalid positions, duplicate capabilities, and invalid load are rejected', () => {
  assert.throws(() => planGyroidialMesh([{ ...nodes[0], position: { x: 2, y: 0, z: 0 } }]), /normalized position/);
  assert.throws(() => planGyroidialMesh([{ ...nodes[0], tensor: { capabilities: ['text', 'text'], capacity: 2, load: 0 } }]), /unique tensor.capabilities/);
  assert.throws(() => planGyroidialMesh([{ ...nodes[0], tensor: { capabilities: ['text'], capacity: 2, load: 3 } }]), /capacity\/load/);
});

test('unsafe topology options fail closed', () => {
  assert.throws(() => planGyroidialMesh(nodes, { maxNeighbors: 99 }), /maxNeighbors/);
  assert.throws(() => planGyroidialMesh(nodes, { surfaceTolerance: 0 }), /surfaceTolerance/);
  assert.throws(() => planGyroidialMesh(nodes, { spatialWeight: 0, surfaceWeight: 0 }), /affinity weights/);
});

test('task candidate ranking filters missing capabilities and saturated nodes', () => {
  const plan = planGyroidialMesh(nodes);
  const candidates = rankTaskCandidates({ requiredCapabilities: ['reasoning', 'text'] }, plan);
  assert.deepEqual(candidates.map(item => item.nodeId), ['node-d', 'node-a']);
  assert.ok(candidates.every(item => item.availableSlots > 0));
  assert.ok(candidates.every(item => item.matchedCapabilities.includes('reasoning')));
});

test('candidate ranking is deterministic and does not dispatch tasks', () => {
  const plan = planGyroidialMesh(nodes);
  const task = { requiredCapabilities: ['text'] };
  assert.deepEqual(rankTaskCandidates(task, plan), rankTaskCandidates(task, plan));
  assert.equal(Object.hasOwn(plan, 'dispatch'), false);
});

test('invalid task contracts and mesh plans are rejected', () => {
  const plan = planGyroidialMesh(nodes);
  assert.throws(() => rankTaskCandidates({}, plan), /requiredCapabilities/);
  assert.throws(() => rankTaskCandidates({ requiredCapabilities: ['text', 'text'] }, plan), /requiredCapabilities/);
  assert.throws(() => rankTaskCandidates({ requiredCapabilities: [] }, null), /valid gyroidial mesh plan/);
});
