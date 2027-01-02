'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ROLES: canonicalRoles, validateRoleRegistry } = require('../FieldCore/agent-role-registry.cjs');
const { ROLES: quantumRoles } = require('../QuantumLab/sixteen-role-orchestrator.cjs');
const { ROLES: hiveRoles, createAgentHive } = require('./hive.cjs');
const { createTaskRecord, validateTaskRecord, transitionTask } = require('../FieldCore/shared-task-contract.cjs');
const { createWorkerLeaseRegistry } = require('../LocalOrchestrator/worker-lease-registry.cjs');

test('QuantumLab and AgentHive consume the exact same canonical role object', () => {
  assert.strictEqual(quantumRoles, canonicalRoles);
  assert.strictEqual(hiveRoles, canonicalRoles);
  assert.equal(validateRoleRegistry(canonicalRoles), true);
});

test('all role dependencies resolve before any scheduler is constructed', () => {
  const ids = new Set(canonicalRoles.map(role => role.id));
  assert.equal(ids.size, 16);
  for (const role of canonicalRoles) {
    for (const dependency of role.dependsOn) assert.ok(ids.has(dependency), role.id + ' -> ' + dependency);
  }
  const invalidRoles = canonicalRoles.map((role, index) => index === 0 ? { ...role, dependsOn: ['missing-role'] } : role);
  assert.throws(() => createAgentHive({
    roles: invalidRoles,
    invokeRole: async () => ({ output: 'must not execute' }),
    autonomyPolicy: { allowActions: ['agent_hive_local_compute'], denyActions: [], riskByAction: { agent_hive_local_compute: 'compute' } },
    resolveAdmissionContext: async () => ({})
  }), /role_dependency_missing/);
});

test('shared task contract and local lease journal expose compatible lifecycle primitives', t => {
  const proposed = createTaskRecord({ taskId: 'contract-test-001', source: 'cross-component-contract', goal: 'verify task and lease lifecycle' });
  assert.equal(validateTaskRecord(proposed), true);
  const approved = transitionTask(proposed, 'approved', { approvalState: 'approved', actor: 'test-operator' });
  const running = transitionTask(approved, 'running');
  assert.equal(running.status, 'running');
  assert.equal(running.approvalState, 'approved');

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-contract-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const registry = createWorkerLeaseRegistry({ eventLogPath: path.join(root, 'leases.jsonl') });
  for (const method of ['registerWorker', 'heartbeatWorker', 'enqueueTask', 'claimTask', 'heartbeat', 'completeTask', 'failTask', 'snapshot', 'verify']) {
    assert.equal(typeof registry[method], 'function', 'missing lease API: ' + method);
  }
  const verified = registry.verify();
  assert.equal(verified.ok, true);
  assert.equal(verified.eventCount, 0);
});

test('Hive requires an explicit trusted admission provider and never dispatches on missing provider', () => {
  assert.throws(() => createAgentHive({
    roles: canonicalRoles,
    invokeRole: async () => ({ output: 'must not execute' }),
    autonomyPolicy: { allowActions: ['agent_hive_local_compute'], denyActions: [], riskByAction: { agent_hive_local_compute: 'compute' } }
  }), /trusted_admission_context_provider_required/);
});
