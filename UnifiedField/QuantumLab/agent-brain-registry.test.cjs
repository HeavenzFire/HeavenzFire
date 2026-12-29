'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLES } = require('../FieldCore/agent-role-registry.cjs');
const { ROLE_BRAINS, validateRoleBrains } = require('./agent-brain-registry.cjs');

test('ROLE_BRAINS covers every canonical role with a stable named worker identity', () => {
  assert.equal(validateRoleBrains(), true);
  assert.deepEqual(Object.keys(ROLE_BRAINS).sort(), ROLES.map(role => role.id).sort());
  const workerIds = new Set();
  for (const role of ROLES) {
    const brain = ROLE_BRAINS[role.id];
    assert.equal(brain.roleId, role.id);
    assert.equal(brain.workerId, 'hf-role-' + role.id);
    assert.ok(!workerIds.has(brain.workerId), 'worker ID must be unique: ' + brain.workerId);
    workerIds.add(brain.workerId);
    assert.equal(brain.provider, 'ollama-local-openai-compatible');
    assert.match(brain.model, /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/);
    assert.equal(brain.endpoint, 'http://127.0.0.1:11434');
    assert.equal(brain.routePath, '/v1/chat/completions');
  }
});

test('every role has an explicit model identity; generic model aliases are not accepted', () => {
  const models = new Set();
  for (const role of ROLES) {
    const model = ROLE_BRAINS[role.id].model;
    assert.ok(model && model.trim());
    assert.notEqual(model, 'default');
    assert.notEqual(model, 'latest');
    models.add(model);
  }
  assert.deepEqual([...models].sort(), [
    'heavenzfire-runtime:latest',
    'heavenzfire:latest',
    'llama3.2:1b',
    'qwen2.5:0.5b'
  ]);
});
