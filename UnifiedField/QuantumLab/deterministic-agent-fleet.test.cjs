'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLES } = require('./sixteen-role-orchestrator.cjs');
const { PLAN_STATE, planDeterministicAgentFleet } = require('./deterministic-agent-fleet.cjs');

const localBackends = [
  { id: 'node-b', kind: 'local', model: 'qwen-small', state: 'healthy', capabilities: ['chat'], priority: 20, maxParallel: 2 },
  { id: 'node-a', kind: 'local', model: 'gemma-small', state: 'healthy', capabilities: ['chat'], priority: 10, maxParallel: 2 },
  { id: 'offline', kind: 'local', model: 'offline', state: 'unhealthy', capabilities: ['chat'], priority: 0, maxParallel: 8 }
];

test('plans sixteen roles without claiming live agents', () => {
  const plan = planDeterministicAgentFleet({ backends: localBackends, requestedParallelism: 8 });
  assert.equal(plan.roleSlotCount, 16);
  assert.equal(plan.assignedRoleSlots, 16);
  assert.equal(plan.unassignedRoleSlots, 0);
  assert.equal(plan.liveAgentProcesses, 0);
  assert.equal(plan.executionStarted, false);
  assert.ok(plan.assignments.every(item => item.state === PLAN_STATE));
});

test('routing is deterministic across input order and matches expected assignments', () => {
  const first = planDeterministicAgentFleet({ backends: localBackends, requestedParallelism: 4 });
  const reversed = planDeterministicAgentFleet({
    backends: [...localBackends].reverse(),
    requestedParallelism: 4
  });
  assert.deepEqual(first, reversed);
  assert.deepEqual(first.assignments.slice(0, 4).map(item => item.backendId), [
    'node-a', 'node-b', 'node-a', 'node-b'
  ]);
  assert.deepEqual([...new Set(first.assignments.map(item => item.backendId))].sort(), [
    'node-a', 'node-b'
  ]);
  assert.equal(first.assignments.filter(item => item.backendId === 'node-a').length, 8);
  assert.equal(first.assignments.filter(item => item.backendId === 'node-b').length, 8);
});

test('backend ID tie-breaking is locale-independent', () => {
  const roles = [{ id: 'one', dependsOn: [] }];
  const backends = [
    { id: 'Z-node', kind: 'local', model: 'model-a', state: 'healthy', capabilities: ['chat'], maxParallel: 1 },
    { id: 'a-node', kind: 'local', model: 'model-z', state: 'healthy', capabilities: ['chat'], maxParallel: 1 }
  ];
  const first = planDeterministicAgentFleet({ roles, backends });
  const reversed = planDeterministicAgentFleet({ roles, backends: [...backends].reverse() });
  assert.deepEqual(first, reversed);
  assert.equal(first.assignments[0].backendId, 'Z-node');
});

test('parallelism respects request, global cap, backend capacity, and role count', () => {
  const plan = planDeterministicAgentFleet({
    backends: localBackends,
    requestedParallelism: 12,
    maxParallel: 3
  });
  assert.equal(plan.effectiveParallelism, 3);
  assert.equal(plan.backendCapacitySlots, 4);

  const oneRole = planDeterministicAgentFleet({
    roles: [{ id: 'only-role', dependsOn: [] }],
    backends: localBackends,
    requestedParallelism: 8,
    maxParallel: 8
  });
  assert.equal(oneRole.effectiveParallelism, 1);
});

test('rejects non-string, empty, and oversized custom role titles', () => {
  for (const title of [42, {}, '', 'x'.repeat(129)]) {
    assert.throws(() => planDeterministicAgentFleet({
      roles: [{ id: 'custom', title, dependsOn: [] }],
      backends: localBackends
    }), /role title/);
  }
});

test('remote backends require explicit opt-in', () => {
  const remote = {
    id: 'remote-1', kind: 'remote', model: 'remote-model',
    state: 'healthy', capabilities: ['chat'], priority: 1, maxParallel: 4
  };
  assert.equal(planDeterministicAgentFleet({ backends: [remote] }).assignedRoleSlots, 0);
  const allowed = planDeterministicAgentFleet({ backends: [remote], allowRemote: true });
  assert.equal(allowed.assignedRoleSlots, 16);
  assert.equal(allowed.remoteBackendsAllowed, true);
});

test('no eligible backend leaves roles unassigned', () => {
  const plan = planDeterministicAgentFleet({ backends: [] });
  assert.equal(plan.unassignedRoleSlots, 16);
  assert.ok(plan.assignments.every(item => item.state === 'UNASSIGNED_NO_HEALTHY_BACKEND'));
});

test('invalid dependency order and duplicate backend IDs fail closed', () => {
  assert.throws(() => planDeterministicAgentFleet({
    roles: [{ id: 'child', dependsOn: ['parent'] }, { id: 'parent', dependsOn: [] }],
    backends: localBackends
  }), /dependency order/);
  assert.throws(() => planDeterministicAgentFleet({
    backends: [localBackends[0], localBackends[0]]
  }), /duplicate backend id/);
});

test('role assignment preserves the canonical dependency DAG', () => {
  const plan = planDeterministicAgentFleet({ backends: localBackends });
  const positions = new Map(plan.assignments.map((item, index) => [item.roleId, index]));
  for (const role of ROLES) {
    for (const dependency of role.dependsOn) {
      assert.ok(positions.get(dependency) < positions.get(role.id));
    }
  }
});
