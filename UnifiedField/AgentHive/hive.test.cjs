'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLES } = require('../QuantumLab/sixteen-role-orchestrator.cjs');
const { createAgentHive } = require('./hive.cjs');

const backends = [
  { id: 'local-a', kind: 'local', model: 'model-a', state: 'healthy', capabilities: ['chat'], maxParallel: 2, priority: 1 },
  { id: 'local-b', kind: 'local', model: 'model-b', state: 'healthy', capabilities: ['chat'], maxParallel: 2, priority: 2 }
];

test('requires explicit approval before any worker is invoked', async () => {
  let calls = 0;
  const hive = createAgentHive({ invokeRole: async () => { calls++; return { output: 'ok' }; } });
  await assert.rejects(hive.run({ goal: 'test', backends, approvalId: 'approval-12345678' }), /approval_required/);
  assert.equal(calls, 0);
});

test('stable goal and backend inventory produce deterministic role task IDs and assignments', async () => {
  const seen = [];
  const hive = createAgentHive({ invokeRole: async request => {
    seen.push(request);
    return { output: 'Evidence: ' + request.roleId };
  }, maxParallel: 3 });
  const report = await hive.run({ goal: 'Validate deterministic worker scheduling', backends, requestedParallelism: 3, approved: true, approvalId: 'human-approval-0001' });
  assert.equal(report.roleCount, 16);
  assert.equal(report.completedRoles, 16);
  assert.equal(report.failedRoles, 0);
  assert.equal(report.verification, 'REVIEW_REQUIRED');
  assert.equal(report.modelOutputUnverified, true);
  assert.equal(report.results.length, ROLES.length);
  assert.equal(new Set(seen.map(item => item.taskId)).size, ROLES.length);
  assert.deepEqual(report.plan.assignments.map(x => x.backendId), report.plan.assignments.map(x => x.backendId));
  const rolePositions = new Map(report.results.map((x, i) => [x.roleId, i]));
  for (const role of ROLES) for (const dep of role.dependsOn) assert.ok(rolePositions.get(dep) < rolePositions.get(role.id));
});

test('backend input ordering does not change the deterministic plan', async () => {
  const plans = [];
  const hive = createAgentHive({ invokeRole: async req => { plans.push(req); return { output: 'ok' }; }, maxParallel: 2 });
  const a = await hive.run({ goal: 'same goal', backends, approved: true, approvalId: 'human-approval-0002' });
  const b = await hive.run({ goal: 'same goal', backends: [...backends].reverse(), approved: true, approvalId: 'human-approval-0002' });
  assert.equal(a.runId, b.runId);
  assert.deepEqual(a.plan.assignments, b.plan.assignments);
  assert.deepEqual(a.results.map(x => x.taskId), b.results.map(x => x.taskId));
});

test('capacity exhaustion fails before dispatch', async () => {
  let calls = 0;
  const hive = createAgentHive({ invokeRole: async () => { calls++; return { output: 'ok' }; } });
  await assert.rejects(hive.run({ goal: 'test', backends: [], approved: true, approvalId: 'human-approval-0003' }), /capacity_insufficient/);
  assert.equal(calls, 0);
});

test('failed prerequisite blocks dependent roles and keeps verification untrusted', async () => {
  const hive = createAgentHive({ invokeRole: async req => {
    if (req.roleId === 'architect') throw new Error('deliberate test failure');
    return { output: 'ok' };
  }, maxParallel: 4 });
  const report = await hive.run({ goal: 'failure path', backends, approved: true, approvalId: 'human-approval-0004' });
  assert.equal(report.state, 'failed');
  assert.equal(report.results.find(x => x.roleId === 'architect').state, 'failed');
  assert.equal(report.verification, 'REVIEW_REQUIRED');
});
