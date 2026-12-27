'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAgentEmbodimentRegistry } = require('./agent-embodiment-registry.cjs');
const { createAgentNeuralRuntime, NODE_COUNT } = require('./agent-neural-runtime.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-neural-state-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const registry = createAgentEmbodimentRegistry({
    filePath: path.join(root, 'identities.json'),
    initialAgents: [{ id: 'architect', title: 'Architect' }, { id: 'planner', title: 'Planner' }]
  });
  return { root, registry, stateRoot: path.join(root, 'neural') };
}

test('each canonical agent receives an isolated recurrent state graph', t => {
  const { registry, stateRoot } = fixture(t);
  const neural = createAgentNeuralRuntime({ registry, stateRoot });
  const a = neural.pulse('architect', 'camera: person box', 'vision');
  const b = neural.pulse('planner', 'schedule: review', 'planning');
  assert.equal(a.activations.length, NODE_COUNT);
  assert.equal(b.activations.length, NODE_COUNT);
  assert.equal(a.tick, 1);
  assert.equal(b.tick, 1);
  assert.notDeepEqual(a.activations, b.activations);
  assert.equal(neural.describe().learnedWeights, false);
  assert.equal(neural.describe().inferenceModel, null);
});

test('recurrent state survives runtime reconstruction', t => {
  const { registry, stateRoot } = fixture(t);
  const first = createAgentNeuralRuntime({ registry, stateRoot });
  const before = first.pulse('architect', 'user confirmed movement', 'movement');
  const second = createAgentNeuralRuntime({ registry, stateRoot });
  assert.deepEqual(second.getState('architect'), before);
  const after = second.pulse('architect', 'new observation', 'sensory');
  assert.equal(after.tick, 2);
});

test('corrupt persisted neural state fails closed rather than resetting', t => {
  const { registry, stateRoot } = fixture(t);
  fs.mkdirSync(stateRoot, { recursive: true });
  const file = path.join(stateRoot, 'architect.json');
  fs.writeFileSync(file, JSON.stringify({ schema: 'wrong', agentId: 'architect', activations: [] }), 'utf8');
  const neural = createAgentNeuralRuntime({ registry, stateRoot });
  assert.throws(() => neural.getState('architect'), { code: 'agent_neural_state_invalid' });
  assert.match(fs.readFileSync(file, 'utf8'), /wrong/);
});

test('unknown or malformed agents cannot create neural state files', t => {
  const { registry, stateRoot } = fixture(t);
  const neural = createAgentNeuralRuntime({ registry, stateRoot });
  assert.equal(neural.getState('../architect'), null);
  assert.equal(neural.pulse('unknown-agent', 'x'), null);
  assert.equal(fs.existsSync(stateRoot), false);
});
