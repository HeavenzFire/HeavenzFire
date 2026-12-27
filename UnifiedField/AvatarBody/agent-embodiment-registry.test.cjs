'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAgentEmbodimentRegistry, SCHEMA } = require('./agent-embodiment-registry.cjs');

function fixture(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-embodiment-'));
  try { fn(path.join(root, 'registry.json')); } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const roles = [{ id: 'architect', title: 'Architect' }, { id: 'planner', title: 'Planner' }];

test('seeds stable embodiment identities for canonical roles and persists them', () => fixture(filePath => {
  const registry = createAgentEmbodimentRegistry({ filePath, initialAgents: roles, now: () => '2026-12-13T00:00:00.000Z' });
  assert.deepEqual(registry.list().map(x => x.agentId), ['architect', 'planner']);
  assert.equal(registry.get('architect').embodiment.body.provider, 'avatar-body');
  const reopened = createAgentEmbodimentRegistry({ filePath, initialAgents: [] });
  assert.equal(reopened.get('planner').displayName, 'Planner');
  assert.equal(JSON.parse(fs.readFileSync(filePath, 'utf8')).schema, SCHEMA);
}));

test('updates voice and avatar references without replacing agent identity', () => fixture(filePath => {
  let tick = 0;
  const registry = createAgentEmbodimentRegistry({ filePath, initialAgents: roles, now: () => new Date(Date.UTC(2026, 11, 13, 0, 0, tick++)).toISOString() });
  const before = registry.get('architect');
  const after = registry.upsert({
    agentId: 'architect',
    embodiment: {
      avatar: { provider: 'synthetic', avatarId: 'avatar-architect', assetRef: 'asset://architect-look' },
      voice: { provider: 'local', voiceId: 'voice-architect', assetRef: null },
      body: { provider: 'avatar-body', bodyId: 'body-architect' }
    }
  });
  assert.equal(after.createdAt, before.createdAt);
  assert.notEqual(after.updatedAt, before.updatedAt);
  assert.equal(after.embodiment.avatar.avatarId, 'avatar-architect');
  assert.equal(after.embodiment.voice.voiceId, 'voice-architect');
}));

test('rejects invalid identifiers, provider values, and unknown fields', () => fixture(filePath => {
  const registry = createAgentEmbodimentRegistry({ filePath, initialAgents: roles });
  assert.throws(() => registry.upsert({ agentId: '../bad', displayName: 'Bad', role: 'Bad' }), /agent_id_invalid/);
  assert.throws(() => registry.upsert({
    agentId: 'architect',
    embodiment: { avatar: { provider: 'unknown', avatarId: 'x' } }
  }), /avatar_provider_unsupported/);
  assert.throws(() => registry.upsert({
    agentId: 'architect', apiKey: 'must-not-be-stored'
  }), /agent_input_unknown_field/);
}));

test('rejects corrupt registry files and duplicate agent IDs', () => fixture(filePath => {
  fs.writeFileSync(filePath, JSON.stringify({ schema: 'wrong', agents: [] }));
  assert.throws(() => createAgentEmbodimentRegistry({ filePath }), /registry_schema_invalid/);
  fs.writeFileSync(filePath, JSON.stringify({
    schema: SCHEMA,
    agents: [
      { agentId: 'architect', displayName: 'A', role: 'A', embodiment: {}, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
      { agentId: 'architect', displayName: 'B', role: 'B', embodiment: {}, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }
    ]
  }));
  assert.throws(() => createAgentEmbodimentRegistry({ filePath }), /duplicate_agent_id/);
}));

test('refuses symlink registry paths and bounds persisted data', () => fixture(filePath => {
  const target = filePath + '.target';
  fs.writeFileSync(target, '{}');
  fs.symlinkSync(target, filePath);
  assert.throws(() => createAgentEmbodimentRegistry({ filePath, initialAgents: roles }), /registry_path_not_regular_file/);
}));
