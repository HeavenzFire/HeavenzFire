'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildStaticManifold, BraidTensorRegistry, hasDependencyCycle,
  createSharedTaskLanes, evaluateAdmission, evaluateAdmissionFromLanes
} = require('./gyroid-braid-engine.cjs');

const allowed = {
  action: 'repo.read', taskId: 'task-1',
  policy: { allowActions: ['repo.read'], denyActions: [], requireApproval: false },
  evidence: { status: 'verified', refs: ['sha256:evidence'] },
  approval: { status: 'not_required' }
};

test('static manifold is deterministic, periodic, and precomputed', () => {
  const a = buildStaticManifold({ bins: 6 });
  const b = buildStaticManifold({ bins: 6 });
  assert.deepEqual(a.routes, b.routes);
  assert.deepEqual(a.costs, b.costs);
  assert.equal(a.route(0.2, 1.1, 2.2).worker, a.route(0.2 + 2 * Math.PI, 1.1, 2.2).worker);
});

test('Yang-Baxter, non-commutativity, and inverse relations hold', () => {
  assert.deepEqual(BraidTensorRegistry.verifyRelations(), {
    yangBaxter: true, nonCommutative: true, inverseConsistent: true
  });
});

test('braid words preserve order and inverse cancellation', () => {
  const a = new BraidTensorRegistry(4);
  const b = new BraidTensorRegistry(4);
  a.apply(0, 1); a.apply(0, 2);
  b.apply(0, 2); b.apply(0, 1);
  assert.notDeepEqual(a.snapshot(0), b.snapshot(0));
  a.apply(1, 1); a.apply(1, -1);
  assert.deepEqual(a.snapshot(1), [1, 0, 0, 1]);
});

test('dependency cycle detection is separate and exact', () => {
  assert.equal(hasDependencyCycle(4, [[0,1],[1,2],[2,3]]), false);
  assert.equal(hasDependencyCycle(3, [[0,1],[1,2],[2,0]]), true);
  assert.equal(hasDependencyCycle(1, [[0,0]]), true);
});

test('shared task lanes use one SharedArrayBuffer with typed views', () => {
  const lanes = createSharedTaskLanes(32);
  assert.ok(lanes.buffer instanceof SharedArrayBuffer);
  assert.equal(lanes.x.buffer, lanes.buffer);
  assert.equal(lanes.y.buffer, lanes.buffer);
  assert.equal(lanes.z.buffer, lanes.buffer);
  lanes.x[0] = 1.25;
  assert.equal(lanes.x[0], 1.25);
});

test('ternary deny and abstain cannot be promoted by topology', () => {
  const manifold = buildStaticManifold({ bins: 4 });
  const braids = new BraidTensorRegistry(8);
  const denied = evaluateAdmission({
    ...allowed, policy: { allowActions: ['repo.read'], denyActions: ['repo.read'], requireApproval: false }
  }, manifold, braids, { x: 1, y: 2, z: 3, dagId: 0, generator: 1 });
  assert.equal(denied.decision.decision, -1);
  assert.equal(denied.route, null);
  assert.equal(braids.steps[0], 0);
  const abstain = evaluateAdmission({
    ...allowed, evidence: { status: 'not_run', refs: [] }
  }, manifold, braids, { x: 1, y: 2, z: 3, dagId: 0, generator: 1 });
  assert.equal(abstain.decision.decision, 0);
  assert.equal(braids.steps[0], 0);
});

test('allow decision routes and records braid without changing policy result', () => {
  const manifold = buildStaticManifold({ bins: 4 });
  const braids = new BraidTensorRegistry(8);
  const out = evaluateAdmission(allowed, manifold, braids,
    { x: 1, y: 2, z: 3, dagId: 0, generator: 1 });
  assert.equal(out.decision.decision, 1);
  assert.ok(out.route.worker < manifold.workerCount);
  assert.equal(out.braid.steps, 1);
});


test('admitted path reads shared coordinate lanes directly without task-object copying', () => {
  const manifold = buildStaticManifold({ bins: 4 });
  const braids = new BraidTensorRegistry(8);
  const lanes = createSharedTaskLanes(2);
  lanes.x[0] = 1; lanes.y[0] = 2; lanes.z[0] = 3;
  const out = evaluateAdmissionFromLanes(allowed, manifold, braids, lanes, 0, 0, 2);
  assert.equal(out.decision.decision, 1);
  assert.ok(out.route.worker < manifold.workerCount);
  assert.equal(out.braid.steps, 1);
  const blocked = evaluateAdmissionFromLanes({
    ...allowed, evidence: { status: 'not_run', refs: [] }
  }, manifold, braids, lanes, 1, 0, 1);
  assert.equal(blocked.decision.decision, 0);
  assert.equal(braids.steps[0], 1);
});
\ntest('input bounds are validated', () => {
  assert.throws(() => buildStaticManifold({ bins: 1 }), /bins/);
  assert.throws(() => new BraidTensorRegistry(0), /capacity/);
  assert.throws(() => hasDependencyCycle(2, [[0, 2]]), /endpoint/);
});
