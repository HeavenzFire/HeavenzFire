'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { RISK, evaluateAutonomyAdmission, selectEnergyEfficientBackend } = require('./autonomy-core.cjs');
function valid(overrides = {}) { const base = { action: 'analyze_fixture', taskId: 'task-00000001', riskClass: RISK.COMPUTE, policy: { allowActions: ['analyze_fixture'], denyActions: [] }, evidence: { status: 'verified', refs: ['sha256:fixture'] }, approval: { status: 'not_required' }, safety: { enabled: true, killSwitch: false, isolationVerified: true }, budget: { remainingEnergyWh: 10, remainingRuntimeMs: 5000 }, estimated: { energyWh: 1, runtimeMs: 500 }, ...overrides }; base.policy = { allowActions: ['analyze_fixture'], denyActions: [], riskByAction: { analyze_fixture: base.riskClass }, ...(overrides.policy || {}) }; return base; }
test('bounded pre-authorized compute runs without per-task approval', () => { const r = evaluateAutonomyAdmission(valid()); assert.equal(r.decision, 1); assert.equal(r.autonomousDispatch, true); assert.equal(r.approvalRequired, false); });
test('read-only work is eligible for autonomous admission', () => { assert.equal(evaluateAutonomyAdmission(valid({ riskClass: RISK.READ_ONLY })).decision, 1); });
test('reversible writes require exact task-scoped approval', () => { const r = evaluateAutonomyAdmission(valid({ riskClass: RISK.REVERSIBLE_WRITE, approval: { status: 'approved', action: 'analyze_fixture', taskId: 'task-00000001' } })); assert.equal(r.decision, 1); assert.equal(r.approvalRequired, true); });
test('write without approval abstains', () => { assert.equal(evaluateAutonomyAdmission(valid({ riskClass: RISK.REVERSIBLE_WRITE })).decision, 0); });
test('external effects require approval', () => { const r = evaluateAutonomyAdmission(valid({ riskClass: RISK.EXTERNAL_EFFECT })); assert.equal(r.decision, 0); assert.equal(r.approvalRequired, true); });
test('irreversible actions are denied even with approval', () => { const r = evaluateAutonomyAdmission(valid({ riskClass: RISK.IRREVERSIBLE, approval: { status: 'approved', action: 'analyze_fixture', taskId: 'task-00000001' } })); assert.equal(r.decision, -1); assert.deepEqual(r.reasons, ['irreversible_action_forbidden']); });
test('kill switch denies and unverified isolation abstains', () => { assert.equal(evaluateAutonomyAdmission(valid({ safety: { enabled: true, killSwitch: true, isolationVerified: true } })).decision, -1); assert.equal(evaluateAutonomyAdmission(valid({ safety: { enabled: true, killSwitch: false, isolationVerified: false } })).decision, 0); });
test('unknown kill-switch state abstains', () => { const r = evaluateAutonomyAdmission(valid({ safety: { enabled: true, isolationVerified: true } })); assert.equal(r.decision, 0); assert.deepEqual(r.reasons, ['kill_switch_state_unknown']); });
test('caller cannot downgrade a policy-classified write into compute', () => { const r = evaluateAutonomyAdmission(valid({ riskClass: RISK.COMPUTE, policy: { riskByAction: { analyze_fixture: RISK.REVERSIBLE_WRITE } } })); assert.equal(r.decision, -1); assert.deepEqual(r.reasons, ['action_risk_classification_mismatch']); });
test('resource budget overrun is denied', () => { const r = evaluateAutonomyAdmission(valid({ estimated: { energyWh: 11, runtimeMs: 500 } })); assert.equal(r.decision, -1); assert.deepEqual(r.reasons, ['resource_budget_exceeded']); });
test('incomplete evidence abstains', () => { assert.equal(evaluateAutonomyAdmission(valid({ evidence: { status: 'incomplete', refs: ['sha256:fixture'] } })).decision, 0); });
test('explicit deny overrides allowlist', () => { assert.equal(evaluateAutonomyAdmission(valid({ policy: { allowActions: ['analyze_fixture'], denyActions: ['analyze_fixture'] } })).decision, -1); });
test('backend planner minimizes energy, then latency, then stable ID', () => { const r = selectEnergyEfficientBackend({ requiredCapabilities: ['node-test'], backends: [{ id: 'z-fast', healthy: true, capacityAvailable: true, energyPerTaskWh: 2, latencyMs: 5, capabilities: ['node-test'] }, { id: 'b-low', healthy: true, capacityAvailable: true, energyPerTaskWh: 1, latencyMs: 30, capabilities: ['node-test'] }, { id: 'a-low', healthy: true, capacityAvailable: true, energyPerTaskWh: 1, latencyMs: 30, capabilities: ['node-test'] }, { id: 'offline', healthy: false, capacityAvailable: true, energyPerTaskWh: 0, latencyMs: 1, capabilities: ['node-test'] }] }); assert.equal(r.selected.id, 'a-low'); });
test('backend planner returns no selection when constraints cannot be met', () => { const r = selectEnergyEfficientBackend({ maxEnergyWh: 0.5, backends: [{ id: 'worker', healthy: true, capacityAvailable: true, energyPerTaskWh: 1, latencyMs: 1, capabilities: [] }] }); assert.equal(r.selected, null); });


test('external cloud dispatch remains blocked without signed approval provenance', () => {
  const r = evaluateAutonomyAdmission(valid({
    action: 'agent_hive.role_inference',
    taskId: 'role-task-00000001',
    riskClass: RISK.EXTERNAL_EFFECT,
    policy: {
      allowActions: ['agent_hive.role_inference'],
      denyActions: [],
      riskByAction: { 'agent_hive.role_inference': RISK.EXTERNAL_EFFECT }
    },
    evidence: { status: 'incomplete', refs: [] },
    approval: { status: 'pending' }
  }));
  assert.equal(r.decision, 0);
  assert.equal(r.autonomousDispatch, false);
});

test('external cloud dispatch does not treat workflow metadata as verified evidence', () => {
  const r = evaluateAutonomyAdmission(valid({
    action: 'agent_hive.role_inference',
    taskId: 'role-task-00000002',
    riskClass: RISK.EXTERNAL_EFFECT,
    policy: {
      allowActions: ['agent_hive.role_inference'],
      denyActions: [],
      riskByAction: { 'agent_hive.role_inference': RISK.EXTERNAL_EFFECT }
    },
    evidence: { status: 'incomplete', refs: ['github-run:12345', 'actor:operator'] },
    approval: { status: 'approved', action: 'agent_hive.role_inference', taskId: 'role-task-00000002' }
  }));
  assert.equal(r.decision, 0);
  assert.equal(r.autonomousDispatch, false);
});
