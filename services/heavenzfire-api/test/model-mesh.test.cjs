'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_TARGETS, agreementScores, runMesh } = require('../model-mesh.cjs');

test('default mesh defines Qwen, Muse, Gemini, and GPT routes', () => {
  assert.deepEqual(DEFAULT_TARGETS.map(target => target.id), ['qwen', 'muse', 'gemini', 'gpt']);
  assert.equal(DEFAULT_TARGETS[0].provider, 'ollama');
  assert.equal(DEFAULT_TARGETS[1].model, 'gemma3:1b');
  assert.equal(DEFAULT_TARGETS[2].provider, 'gemini');
  assert.equal(DEFAULT_TARGETS[3].provider, 'openai');
});

test('superposition evaluates all targets concurrently and preserves failures', async () => {
  let active = 0;
  let peak = 0;
  const targets = [
    { id: 'qwen', provider: 'ollama', model: 'qwen-test' },
    { id: 'muse', provider: 'ollama', model: 'muse-test' },
    { id: 'gemini', provider: 'gemini', model: 'gemini-test' }
  ];
  const result = await runMesh({
    prompt: 'Test parallel model evaluation',
    mode: 'superposition',
    targets,
    dispatch: async (_provider, model) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 10));
      active -= 1;
      if (model === 'muse-test') throw new Error('simulated provider outage');
      return model === 'qwen-test' ? 'Evidence and verification matter.' : 'Verification requires evidence.';
    }
  });
  assert.equal(peak, 3);
  assert.equal(result.states.length, 2);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].target, 'muse');
  assert.match(result.interpretation, /not quantum interference/);
});

test('agreement scoring ranks lexical overlap without calling it probability', () => {
  const ranked = agreementScores([
    { target: 'a', text: 'evidence verification record audit', latencyMs: 10 },
    { target: 'b', text: 'evidence verification record review', latencyMs: 12 },
    { target: 'c', text: 'blue ocean mountain landscape', latencyMs: 8 }
  ]);
  assert.equal(ranked[0].target, 'a');
  assert.ok(ranked[0].agreement > ranked[2].agreement);
  assert.equal(typeof ranked[0].agreement, 'number');
});

test('collapse-fast returns the first valid response and reports adapter cancellation limitation', async () => {
  const result = await runMesh({
    prompt: 'race test',
    mode: 'collapse-fast',
    targets: [
      { id: 'slow', provider: 'ollama', model: 'slow' },
      { id: 'fast', provider: 'gemini', model: 'fast' }
    ],
    dispatch: async (_provider, model) => {
      await new Promise(resolve => setTimeout(resolve, model === 'fast' ? 5 : 30));
      return model;
    }
  });
  assert.equal(result.collapsedState.target, 'fast');
  assert.equal(result.cancellation, 'not_supported_by_current_provider_adapters');
});

test('mesh rejects unknown modes, duplicate IDs, and unsupported providers', async () => {
  const dispatch = async () => 'ok';
  await assert.rejects(runMesh({ prompt: 'x', mode: 'quantum', targets: DEFAULT_TARGETS, dispatch }), { code: 'invalid_mesh_mode' });
  await assert.rejects(runMesh({ prompt: 'x', targets: [
    { id: 'same', provider: 'ollama', model: 'a' },
    { id: 'same', provider: 'ollama', model: 'b' }
  ], dispatch }), { code: 'invalid_mesh_target' });
  await assert.rejects(runMesh({ prompt: 'x', targets: [
    { id: 'bad', provider: 'unknown', model: 'a' }
  ], dispatch }), { code: 'invalid_mesh_target' });
});

test('collapse-consensus synthesizes ranked independent outputs', async () => {
  const calls = [];
  const result = await runMesh({
    prompt: 'What makes an audit reliable?',
    mode: 'collapse-consensus',
    targets: [
      { id: 'qwen', provider: 'ollama', model: 'qwen' },
      { id: 'gpt', provider: 'openai', model: 'gpt' }
    ],
    dispatch: async (provider, model, messages) => {
      calls.push({ provider, model, messages });
      return model === 'synth' ? 'A reliable audit preserves evidence and independent verification.' : 'Evidence and independent verification make audits reliable.';
    },
    synthProvider: 'ollama',
    synthModel: 'synth'
  });
  assert.match(result.collapsedOutput, /reliable audit/);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].model, 'synth');
  assert.match(calls[2].messages[1].content, /Original prompt:\n/);
  assert.match(calls[2].messages[1].content, /Independent model responses:\n/);
  assert.equal(result.states.length, 2);
});
