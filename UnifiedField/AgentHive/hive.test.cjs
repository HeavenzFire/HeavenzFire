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
  const hive = createAgentHive({ authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: request.approvalId }), invokeRole: async () => { calls++; return { output: 'ok' }; } });
  await assert.rejects(hive.run({ goal: 'test', backends, approvalId: 'approval-12345678' }), /approval_required/);
  assert.equal(calls, 0);
});

test('stable goal and backend inventory produce deterministic role task IDs and assignments', async () => {
  const seen = [];
  const hive = createAgentHive({ authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: request.approvalId }), invokeRole: async request => {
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
  assert.ok(report.results.every(item => item.admission && item.admission.decision === 1));
  assert.equal(new Set(seen.map(item => item.taskId)).size, ROLES.length);
  assert.deepEqual(report.plan.assignments.map(x => x.backendId), report.plan.assignments.map(x => x.backendId));
  const rolePositions = new Map(report.results.map((x, i) => [x.roleId, i]));
  for (const role of ROLES) for (const dep of role.dependsOn) assert.ok(rolePositions.get(dep) < rolePositions.get(role.id));
});

test('dispatch concurrency never exceeds healthy backend capacity', async () => {
  let active = 0;
  let observedMaximum = 0;
  const hive = createAgentHive({ authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: request.approvalId }),
    maxParallel: 8,
    invokeRole: async request => {
      active++;
      observedMaximum = Math.max(observedMaximum, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active--;
      return { output: 'completed ' + request.roleId };
    }
  });
  const report = await hive.run({
    goal: 'measure bounded dispatch',
    backends: [{ ...backends[0], maxParallel: 2 }],
    requestedParallelism: 8,
    approved: true,
    approvalId: 'human-approval-0005'
  });
  assert.equal(report.maxParallel, 2);
  assert.ok(observedMaximum <= 2);
  assert.equal(observedMaximum, 2);
  assert.equal(report.completedRoles, 16);
});

test('backend input ordering does not change the deterministic plan', async () => {
  const plans = [];
  const hive = createAgentHive({ authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: request.approvalId }), invokeRole: async req => { plans.push(req); return { output: 'ok' }; }, maxParallel: 2 });
  const a = await hive.run({ goal: 'same goal', backends, approved: true, approvalId: 'human-approval-0002' });
  const b = await hive.run({ goal: 'same goal', backends: [...backends].reverse(), approved: true, approvalId: 'human-approval-0002' });
  assert.equal(a.runId, b.runId);
  assert.deepEqual(a.plan.assignments, b.plan.assignments);
  assert.deepEqual(a.results.map(x => x.taskId), b.results.map(x => x.taskId));
});

test('capacity exhaustion fails before dispatch', async () => {
  let calls = 0;
  const hive = createAgentHive({ authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: request.approvalId }), invokeRole: async () => { calls++; return { output: 'ok' }; } });
  await assert.rejects(hive.run({ goal: 'test', backends: [], approved: true, approvalId: 'human-approval-0003' }), /capacity_insufficient/);
  assert.equal(calls, 0);
});

test('failed prerequisite blocks dependent roles and keeps verification untrusted', async () => {
  const hive = createAgentHive({ authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: request.approvalId }), invokeRole: async req => {
    if (req.roleId === 'architect') throw new Error('deliberate test failure');
    return { output: 'ok' };
  }, maxParallel: 4 });
  const report = await hive.run({ goal: 'failure path', backends, approved: true, approvalId: 'human-approval-0004' });
  assert.equal(report.state, 'failed');
  assert.equal(report.results.find(x => x.roleId === 'architect').state, 'failed');
  assert.equal(report.verification, 'REVIEW_REQUIRED');
});

test('heterogeneous backend capacities are enforced independently', async () => {
  const activeByBackend = new Map();
  const maximumByBackend = new Map();
  const hive = createAgentHive({ authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: request.approvalId }),
    maxParallel: 8,
    invokeRole: async request => {
      const next = (activeByBackend.get(request.backendId) || 0) + 1;
      activeByBackend.set(request.backendId, next);
      maximumByBackend.set(request.backendId, Math.max(maximumByBackend.get(request.backendId) || 0, next));
      await new Promise(resolve => setTimeout(resolve, 4));
      activeByBackend.set(request.backendId, activeByBackend.get(request.backendId) - 1);
      return { output: 'completed ' + request.roleId };
    }
  });
  const report = await hive.run({
    goal: 'enforce each backend limit',
    backends: [
      { id: 'single-slot', kind: 'local', model: 'model-a', state: 'healthy', capabilities: ['chat'], maxParallel: 1, priority: 1 },
      { id: 'five-slots', kind: 'local', model: 'model-b', state: 'healthy', capabilities: ['chat'], maxParallel: 5, priority: 2 }
    ],
    requestedParallelism: 6,
    approved: true,
    approvalId: 'human-approval-heterogeneous'
  });
  assert.equal(report.completedRoles, ROLES.length);
  assert.ok(maximumByBackend.get('single-slot') <= 1);
  assert.ok(maximumByBackend.get('five-slots') <= 5);
  assert.ok(maximumByBackend.get('five-slots') > 1);
});


test('missing dispatch admission gate fails closed before any worker invocation', async () => {
  let calls = 0;
  const hive = createAgentHive({ invokeRole: async () => { calls++; return { output: 'must not run' }; } });
  const report = await hive.run({
    goal: 'missing gate must defer', backends,
    approved: true, approvalId: 'human-approval-missing-gate'
  });
  assert.equal(calls, 0);
  assert.equal(report.state, 'failed');
  assert.equal(report.completedRoles, 0);
  assert.ok(report.results.every(item => item.state === 'blocked'));
  assert.ok(report.results.some(item => item.error === 'dispatch_admission_missing_or_failed'));
});

test('dispatch admission abstention blocks all workers', async () => {
  let calls = 0;
  const hive = createAgentHive({
    authorizeDispatch: async request => ({ decision: 0, taskId: request.taskId, approvalId: request.approvalId }),
    invokeRole: async () => { calls++; return { output: 'must not run' }; }
  });
  const report = await hive.run({
    goal: 'abstention must not dispatch', backends,
    approved: true, approvalId: 'human-approval-abstain-01'
  });
  assert.equal(calls, 0);
  assert.equal(report.completedRoles, 0);
  assert.ok(report.results.every(item => item.state === 'blocked'));
  assert.ok(report.results.some(item => item.error === 'dispatch_admission_not_approved_or_scope_mismatch'));
  assert.ok(report.results.filter(item => item.error === 'dispatch_admission_not_approved_or_scope_mismatch').every(item => item.admission && item.admission.decision === 0));
});

test('dispatch admission must be bound to exact task and approval IDs', async () => {
  let calls = 0;
  const hive = createAgentHive({
    authorizeDispatch: async request => ({ decision: 1, taskId: 'different-task', approvalId: request.approvalId }),
    invokeRole: async () => { calls++; return { output: 'must not run' }; }
  });
  const report = await hive.run({
    goal: 'scope mismatch must block', backends,
    approved: true, approvalId: 'human-approval-scope-01'
  });
  assert.equal(calls, 0);
  assert.equal(report.completedRoles, 0);
});


test('dispatch admission exceptions fail closed', async () => {
  let calls = 0;
  const hive = createAgentHive({
    authorizeDispatch: async () => { throw new Error('policy service unavailable'); },
    invokeRole: async () => { calls++; return { output: 'must not run' }; }
  });
  const report = await hive.run({
    goal: 'authorization outage must block', backends,
    approved: true, approvalId: 'human-approval-error-01'
  });
  assert.equal(calls, 0);
  assert.equal(report.completedRoles, 0);
  assert.ok(report.results.some(item => item.error === 'dispatch_admission_missing_or_failed'));
});

test('dispatch admission approval ID must match the active run approval', async () => {
  let calls = 0;
  const hive = createAgentHive({
    authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: 'different-approval' }),
    invokeRole: async () => { calls++; return { output: 'must not run' }; }
  });
  const report = await hive.run({
    goal: 'approval mismatch must block', backends,
    approved: true, approvalId: 'human-approval-correct-01'
  });
  assert.equal(calls, 0);
  assert.equal(report.completedRoles, 0);
});
