'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAgentEmbodimentRegistry } = require('./agent-embodiment-registry.cjs');
const { createAgentBodyRuntime } = require('./agent-body-runtime.cjs');

test('creates isolated virtual bodies for distinct canonical agents', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-agent-body-'));
  try {
    const registry = createAgentEmbodimentRegistry({
      filePath: path.join(root, 'identities.json'),
      initialAgents: [{ id: 'architect', title: 'Architect' }, { id: 'planner', title: 'Planner' }]
    });
    const runtime = createAgentBodyRuntime({ registry });
    const a = runtime.move('architect', { delta: { x: 0.2 }, userConfirmed: true });
    const b = runtime.move('planner', { delta: { z: -0.2 }, userConfirmed: true });
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    assert.deepEqual(runtime.getState('architect').pose.position, { x: 0.2, y: 0, z: 0 });
    assert.deepEqual(runtime.getState('planner').pose.position, { x: 0, y: 0, z: -0.2 });
    assert.equal(runtime.getState('architect').avatarId, 'architect');
    assert.equal(runtime.getState('planner').avatarId, 'planner');
    const architectCognition = runtime.getCognitionState('architect');
    const plannerCognition = runtime.getCognitionState('planner');
    assert.equal(architectCognition.tick, 1);
    assert.equal(plannerCognition.tick, 1);
    assert.notDeepEqual(architectCognition.activations, plannerCognition.activations);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('routes observations and event cursors to the selected agent only', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-agent-body-'));
  try {
    const registry = createAgentEmbodimentRegistry({
      filePath: path.join(root, 'identities.json'),
      initialAgents: [{ id: 'architect', title: 'Architect' }, { id: 'planner', title: 'Planner' }]
    });
    const runtime = createAgentBodyRuntime({ registry });
    assert.equal(runtime.observe('architect', { sensorId: 'camera.front', type: 'visual', data: { label: 'desk' } }).ok, true);
    assert.equal(runtime.getObservations('architect').length, 1);
    assert.equal(runtime.getObservations('planner').length, 0);
    assert.equal(runtime.getEvents('architect').some(event => event.type === 'perception.observed'), true);
    assert.equal(runtime.getEvents('planner').some(event => event.type === 'perception.observed'), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('unknown and malformed agent IDs fail closed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-agent-body-'));
  try {
    const registry = createAgentEmbodimentRegistry({
      filePath: path.join(root, 'identities.json'),
      initialAgents: [{ id: 'architect', title: 'Architect' }]
    });
    const runtime = createAgentBodyRuntime({ registry });
    assert.equal(runtime.getState('../architect'), null);
    assert.equal(runtime.move('unknown-agent', { delta: { x: 0.1 } }).error, 'agent_not_found');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
