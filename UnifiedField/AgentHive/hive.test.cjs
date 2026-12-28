'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLES } = require('../QuantumLab/sixteen-role-orchestrator.cjs');
const { createAgentHive, stableRunId } = require('./hive.cjs');
const { createFailClosedAdmissionConfiguration } = require('./cloud-hive-runner.cjs');
const { planDeterministicAgentFleet } = require('../QuantumLab/deterministic-agent-fleet.cjs');
const { RISK } = require('../FieldCore/autonomy-core.cjs');

const AUTONOMY_POLICY = Object.freeze({
  allowActions: Object.freeze(['agent_hive_local_compute', 'agent_hive_remote_inference']),
  denyActions: Object.freeze([]),
  riskByAction: Object.freeze({
    agent_hive_local_compute: RISK.COMPUTE,
    agent_hive_remote_inference: RISK.EXTERNAL_EFFECT
  })
});
const ADMISSION_CONTEXT = Object.freeze({
  evidence: { status: 'verified', refs: ['sha256:validated-test-plan'] },
  safety: { enabled: true, killSwitch: false, isolationVerified: true },
  budget: { remainingEnergyWh: 100, remainingRuntimeMs: 120000 },
  estimated: { energyWh: 1, runtimeMs: 1000 },
  approval: { status: 'not_required' }
});
function createTestHive(options = {}) {
  const hive = createAgentHive({ autonomyPolicy: AUTONOMY_POLICY, resolveAdmissionContext: async () => ADMISSION_CONTEXT, ...options });
  return { run: args => hive.run(args) };
}

const backends = [
  { id: 'local-a', kind: 'local', model: 'model-a', state: 'healthy', capabilities: ['chat'], maxParallel: 2, priority: 1 },
  { id: 'local-b', kind: 'local', model: 'model-b', state: 'healthy', capabilities: ['chat'], maxParallel: 2, priority: 2 }
];

test('cloud runner cannot dispatch remote roles before verified isolation and signed admission exist', async () => {
  let calls = 0;
  const admission = createFailClosedAdmissionConfiguration({
    HF_AUTONOMY_ENABLED: 'true',
    HF_AUTONOMY_KILL_SWITCH: 'false',
    HF_CLOUD_REMAINING_ENERGY_WH: '100',
    HF_CLOUD_REMAINING_RUNTIME_MS: '120000',
    HF_CLOUD_ROLE_ESTIMATED_ENERGY_WH: '1',
    HF_CLOUD_ROLE_ESTIMATED_RUNTIME_MS: '1000'
  });
  const hive = createAgentHive({
    ...admission,
    allowRemote: true,
    invokeRole: async () => { calls++; return { output: 'must not run' }; }
  });
  const remoteBackend = [{
    id: 'peerlink-cloud', kind: 'remote', model: 'model-r',
    state: 'healthy', capabilities: ['chat'], maxParallel: 16, priority: 1
  }];
  await assert.rejects(
    hive.run({
      goal: 'cloud admission must remain closed without isolation proof',
      backends: remoteBackend,
      approved: true,
      approvalId: 'human-approval-cloud-01'
    }),
    /autonomy_admission_abstain:execution_isolation_unverified/
  );
  assert.equal(calls, 0);
});

test('requires a trusted admission-context provider before creating the Hive', () => {
  assert.throws(() => createAgentHive({ autonomyPolicy: AUTONOMY_POLICY, invokeRole: async () => ({ output: 'must not run' }) }), /trusted_admission_context_provider_required/);
});

test('trusted safety provider denial prevents every worker invocation', async () => {
  let calls = 0;
  const hive = createTestHive({ resolveAdmissionContext: async () => ({ ...ADMISSION_CONTEXT, safety: { enabled: true, killSwitch: true, isolationVerified: true } }), invokeRole: async () => { calls++; return { output: 'must not run' }; } });
  await assert.rejects(hive.run({ goal: 'kill switch test', backends }), /autonomy_admission_deny/);
  assert.equal(calls, 0);
});

test('verified local compute may run autonomously without a human approval token', async () => {
  let calls = 0;
  const hive = createTestHive({ invokeRole: async () => { calls++; return { output: 'local result' }; } });
  const report = await hive.run({ goal: 'pre-authorized local compute', backends });
  assert.equal(report.action, 'agent_hive_local_compute');
  assert.equal(report.admission.decision, 1);
  assert.equal(report.admission.approvalRequired, false);
  assert.equal(report.approvalId, null);
  assert.equal(report.completedRoles, ROLES.length);
  assert.ok(calls > 0);
});

test('remote inference requires exact task-scoped approval and cannot be configured as compute', async () => {
  let calls = 0;
  const remoteBackend = [{ id: 'remote-a', kind: 'remote', model: 'model-r', state: 'healthy', capabilities: ['chat'], maxParallel: 16, priority: 1 }];
  let grant = false;
  const hive = createTestHive({ allowRemote: true, verifyApproval: async request => request.proposedApproval, resolveAdmissionContext: async ({ action, taskId }) => ({ ...ADMISSION_CONTEXT, approval: grant ? { status: 'approved', action, taskId } : { status: 'not_required' } }), invokeRole: async () => { calls++; return { output: 'ok' }; } });
  const plan = planDeterministicAgentFleet({ roles: ROLES, backends: remoteBackend, requestedParallelism: 4, maxParallel: 4, allowRemote: true });
  const runId = stableRunId('remote approval scope', plan);
  await assert.rejects(hive.run({ goal: 'remote approval scope', backends: remoteBackend, approved: true, approvalId: 'human-approval-remote' }), /approval_pending/);
  assert.equal(calls, 0);
  grant = true;
  const report = await hive.run({ goal: 'remote approval scope', backends: remoteBackend, approved: true, approvalId: 'human-approval-remote' });
  assert.equal(report.action, 'agent_hive_remote_inference');
  assert.equal(report.admission.approvalRequired, true);
  assert.equal(report.completedRoles, ROLES.length);
  assert.ok(calls > 0);
});

test('external effects fail closed without a trusted approval verifier', async () => {
  const remoteBackend = [{ id: 'remote-a', kind: 'remote', model: 'model-r', state: 'healthy', capabilities: ['chat'], maxParallel: 16, priority: 1 }];
  const hive = createTestHive({ allowRemote: true, resolveAdmissionContext: async ({ action, taskId }) => ({ ...ADMISSION_CONTEXT, approval: { status: 'approved', action, taskId } }), invokeRole: async () => ({ output: 'must not run' }) });
  await assert.rejects(hive.run({ goal: 'remote verifier absent', backends: remoteBackend, approved: true, approvalId: 'human-approval-remote' }), /trusted_approval_verifier_required/);
});

test('remote action risk cannot be downgraded by trusted configuration', async () => {
  const remoteBackend = [{ id: 'remote-a', kind: 'remote', model: 'model-r', state: 'healthy', capabilities: ['chat'], maxParallel: 16, priority: 1 }];
  const policy = { allowActions: ['agent_hive_local_compute', 'agent_hive_remote_inference'], denyActions: [], riskByAction: { agent_hive_local_compute: RISK.COMPUTE, agent_hive_remote_inference: RISK.COMPUTE } };
  const hive = createAgentHive({ autonomyPolicy: policy, allowRemote: true, resolveAdmissionContext: async () => ADMISSION_CONTEXT, verifyApproval: async request => request.proposedApproval, invokeRole: async () => ({ output: 'should not run' }) });
  await assert.rejects(hive.run({ goal: 'remote downgrade', backends: remoteBackend }), /trusted_policy_risk_class_mismatch/);
});
test('stable goal and backend inventory produce deterministic role task IDs and assignments', async () => {
  const seen = [];
  const hive = createTestHive({ authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: request.approvalId }), invokeRole: async request => {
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
  assert.equal(seen.length, ROLES.length);
  assert.ok(report.results.every(item => item.admission && item.admission.decision === 1));
  assert.equal(new Set(seen.map(item => item.taskId)).size, ROLES.length);
  assert.equal(report.scheduler.enqueued, ROLES.length);
  assert.equal(report.scheduler.claimed, ROLES.length);
  assert.equal(report.scheduler.acknowledged, ROLES.length);
  assert.equal(report.scheduler.outstanding, 0);
  assert.deepEqual(report.plan.assignments.map(x => x.backendId), report.plan.assignments.map(x => x.backendId));
  const rolePositions = new Map(report.results.map((x, i) => [x.roleId, i]));
  for (const role of ROLES) for (const dep of role.dependsOn) assert.ok(rolePositions.get(dep) < rolePositions.get(role.id));
});

test('dispatch concurrency never exceeds healthy backend capacity', async () => {
  let active = 0;
  let observedMaximum = 0;
  const hive = createTestHive({ authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: request.approvalId }),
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
  const hive = createTestHive({ authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: request.approvalId }),  invokeRole: async req => { plans.push(req); return { output: 'ok' }; }, maxParallel: 2 });
  const a = await hive.run({ goal: 'same goal', backends, approved: true, approvalId: 'human-approval-0002' });
  const b = await hive.run({ goal: 'same goal', backends: [...backends].reverse(), approved: true, approvalId: 'human-approval-0002' });
  assert.equal(a.runId, b.runId);
  assert.deepEqual(a.plan.assignments, b.plan.assignments);
  assert.deepEqual(a.results.map(x => x.taskId), b.results.map(x => x.taskId));
});

test('capacity exhaustion fails before dispatch', async () => {
  let calls = 0;
  const hive = createTestHive({ authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: request.approvalId }),  invokeRole: async () => { calls++; return { output: 'ok' }; } });
  await assert.rejects(hive.run({ goal: 'test', backends: [], approved: true, approvalId: 'human-approval-0003' }), /capacity_insufficient/);
  assert.equal(calls, 0);
});

test('failed prerequisite blocks dependent roles and keeps verification untrusted', async () => {
  const hive = createTestHive({ authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: request.approvalId }),  invokeRole: async req => {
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
  const hive = createTestHive({ authorizeDispatch: async request => ({ decision: 1, taskId: request.taskId, approvalId: request.approvalId }),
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
  // Merged semantics: the run-level trusted ternary policy is the gate when
  // no per-role authorizeDispatch is supplied, so a hive configured with
  // neither admission mechanism cannot even be constructed. The safety
  // guarantee is unchanged — zero worker invocations without a gate — and is
  // now enforced at construction instead of per role. (On main alone, this
  // test expected an all-blocked report; that premise predates the PR's
  // ternary admission, under which local compute runs autonomously once the
  // trusted policy admits it.)
  assert.throws(() => createAgentHive({ invokeRole: async () => { calls++; return { output: 'must not run' }; } }), /trusted_autonomy_policy_required/);
  assert.equal(calls, 0);
});

test('dispatch admission abstention blocks all workers', async () => {
  let calls = 0;
  const hive = createTestHive({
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
  const hive = createTestHive({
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
  const hive = createTestHive({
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
  const hive = createTestHive({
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


test('mandatory identity authorization cannot be omitted at Hive construction', () => {
  assert.throws(() => createAgentHive({
    autonomyPolicy: AUTONOMY_POLICY,
    resolveAdmissionContext: async () => ADMISSION_CONTEXT,
    requireIdentityAuthorization: true,
    invokeRole: async () => ({ output: 'must not run' })
  }), /identity_dispatch_authorizer_required/);
});

test('identity authorization abstention produces zero worker invocations', async () => {
  let calls = 0;
  const hive = createTestHive({
    requireIdentityAuthorization: true,
    authorizeDispatch: async request => ({
      decision: 0,
      taskId: request.taskId,
      approvalId: request.approvalId,
      label: 'abstain',
      reasons: ['identity_attestation_missing']
    }),
    invokeRole: async () => { calls++; return { output: 'must not run' }; }
  });
  const report = await hive.run({ goal: 'identity gate zero invocation proof', backends });
  assert.equal(calls, 0);
  assert.equal(report.completedRoles, 0);
  assert.equal(report.failedRoles, ROLES.length);
  assert.ok(report.results.every(item => item.state === 'blocked' || item.state === 'failed'));
  assert.ok(report.results.some(item => item.admission && item.admission.decision === 0));
});
