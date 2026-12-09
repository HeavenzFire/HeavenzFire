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

test('plans all sixteen canonical roles without claiming live agent processes', () => {
  const plan = planDeterministicAgentFleet({ backends: localBackends, requestedParallelism: 8 });
  assert.equal(plan.roleSlotCount, 16);
  assert.equal(plan.assignedRoleSlots, 16);
  assert.equal(plan.unassignedRoleSlots, 0);
  assert.equal(plan.liveAgentProcesses, 0);
  assert.equal(plan.executionStarted, false);
  assert.ok(plan.assignments.every(item => item.state === PLAN_STATE));
});

test('assignment and report are deterministic regardless of backend input order', () => {
  const a = planDeterministicAgentFleet({ backends: localBackends, requestedParallelism: 4 });
  const b = planDeterministicAgentFleet({ backends: [...localBackends].reverse(), requestedParallelism: 4 });
  assert.deepEqual(a, b);
});

test('parallelism is bounded by request, global cap, and healthy backend capacity', () => {
  const plan = planDeterministicAgentFleet({ backends: localBackends, requestedParallelism: 12, maxParallel: 3 });
  assert.equal(plan.effectiveParallelism, 3);
  assert.equal(plan.backendCapacitySlots, 4);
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

test('rejects invalid custom role titles and caps parallelism by role count', () => {
  for (const title of [42, {}, '', 'x'.repeat(129)]) {
    assert.throws(() => planDeterministicAgentFleet({
      roles: [{ id: 'custom', title, dependsOn: [] }],
      backends: localBackends
    }), /role title/);
  }
  const oneRole = planDeterministicAgentFleet({
    roles: [{ id: 'only-role', dependsOn: [] }],
    backends: localBackends,
    requestedParallelism: 8,
    maxParallel: 8
  });
  assert.equal(oneRole.effectiveParallelism, 1);
});

test('remote backends are excluded unless explicitly enabled', () => {
  const remote = { id: 'remote-1', kind: 'remote', model: 'remote-model', state: 'healthy', capabilities: ['chat'], priority: 1, maxParallel: 4 };
  const denied = planDeterministicAgentFleet({ backends: [remote] });
  assert.equal(denied.assignedRoleSlots, 0);
  const allowed = planDeterministicAgentFleet({ backends: [remote], allowRemote: true });
  assert.equal(allowed.assignedRoleSlots, 16);
  assert.equal(allowed.remoteBackendsAllowed, true);
});

test('no healthy eligible backend leaves every role explicitly unassigned', () => {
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
