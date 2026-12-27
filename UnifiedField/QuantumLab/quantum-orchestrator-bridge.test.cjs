'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createQuantumOrchestratorBridge } = require('./quantum-orchestrator-bridge.cjs');

const roles = [
  { id: 'architect', dependsOn: [] },
  { id: 'planner', dependsOn: ['architect'] },
  { id: 'builder', dependsOn: ['planner'] }
];

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-quantum-orchestrator-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  return createQuantumOrchestratorBridge({
    root: __dirname,
    roles,
    registryRoot: path.join(temp, 'registry'),
    topologyStatePath: path.join(temp, 'topology.json'),
    quantumOutput: path.join(temp, 'results'),
    leaseSeconds: 15
  });
}

test('bridge exposes the braided role topology and Rodin-inspired discrete plan', t => {
  const bridge = fixture(t);
  const health = bridge.health();
  assert.equal(health.enabled, true);
  assert.equal(health.nodeCount, 3);
  assert.equal(health.nodlinkCount, 6);
  assert.equal(bridge.planRoleDag().ok, true);
  const plan = bridge.rodinPlan();
  assert.deepEqual(plan.doubling, [1, 2, 4, 8, 7, 5, 1]);
  assert.equal(plan.winding.uniquePositionCount, 12);
  assert.equal(plan.quadrupling.quadrupledValue, 4);
});

test('registry claims the exact orchestrator task and completes it', async t => {
  const bridge = fixture(t);
  const taskId = 'b4d3d1d7-1f83-4f48-88f0-2d9e4f21a001';
  const claim = await bridge.claimTask({ taskId, goal: 'test shared task', owner: 'orchestrator-test-a' });
  assert.ok(claim);
  assert.equal(claim.lease.status, 'running');
  const competing = await bridge.claimTask({
    taskId: 'c5e4e2e8-2a94-4f59-99f1-3e0a5f32b002',
    goal: 'another task', owner: 'orchestrator-test-b'
  });
  assert.ok(competing);
  assert.notEqual(claim.lease.task_id, competing.lease.task_id);
  await bridge.completeTask(claim.registryTaskId, 'orchestrator-test-a', { completedRoles: 3 });
  const tasks = await bridge._registry('list', []);
  assert.equal(tasks.find(item => item.task_id === claim.registryTaskId).status, 'completed');
});

test('registry task titles beginning with option syntax are passed as data', async t => {
  const bridge = fixture(t);
  const claim = await bridge.claimTask({
    taskId: 'e7f6a4a0-4ca6-417b-b1b4-5f2a7c54d004',
    goal: '--help', owner: 'coordinator-title-test'
  });
  assert.ok(claim);
  assert.equal(claim.lease.title, '--help');
  await bridge.failTask(claim.registryTaskId, 'coordinator-title-test', 'test cleanup');
});

test('a claimed task cannot be claimed by a second coordinator instance', async t => {
  const bridge = fixture(t);
  const taskId = 'd6f5f3f9-3ba5-406a-a0a2-4f1b6a43c003';
  const first = await bridge.claimTask({ taskId, goal: 'exclusive claim', owner: 'coordinator-a' });
  assert.ok(first);
  const second = await bridge.claimTask({ taskId, goal: 'exclusive claim', owner: 'coordinator-b' });
  assert.equal(second, null);
  await bridge.failTask(first.registryTaskId, 'coordinator-a', 'test cleanup');
});

test('quantum simulator is callable through the orchestrator bridge', async t => {
  const bridge = fixture(t);
  const health = await bridge.quantumHealth();
  assert.equal(health.ok, true);
  assert.equal(health.backends.simulator.execution_mode, 'simulation');
  assert.equal(health.backends.hardware.status, 'unavailable');
  const result = await bridge.runQuantumExperiment({ kind: 'bell', shots: 128, seed: 369 });
  assert.equal(result.execution_mode, 'simulation');
  assert.equal(result.shots, 128);
  assert.equal(result.verification.valid, true);
  assert.equal(Object.values(result.result.counts).reduce((a, b) => a + b, 0), 128);
});

test('quantum bridge rejects oversized execution requests before spawning', t => {
  const bridge = fixture(t);
  return assert.rejects(bridge.runQuantumExperiment({ kind: 'bell', shots: 1000000 }), /shots must be 1..4096/);
});
