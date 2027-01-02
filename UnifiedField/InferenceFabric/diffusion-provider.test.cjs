'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDiffusionProvider } = require('./diffusion-provider.cjs');

function fakeFetch(records) {
  return async (url, options = {}) => {
    records.push({ url, options });
    return {
      status: 200,
      text: async () => JSON.stringify({ ok: true, data: [{ id: 'stable-diffusion.cpp' }] })
    };
  };
}

test('diffusion provider refuses non-loopback endpoints unconditionally', () => {
  assert.throws(() => createDiffusionProvider({ baseUrl: 'https://example.com' }), /must_be_loopback/);
});

test('health and model discovery stay on loopback', async () => {
  const records = [];
  const provider = createDiffusionProvider({ fetchImpl: fakeFetch(records) });
  const health = await provider.health();
  const models = await provider.models();
  assert.equal(health.status, 200);
  assert.equal(models.status, 200);
  assert.equal(records.length, 2);
  assert.ok(records.every(item => item.url.startsWith('http://127.0.0.1:11830/')));
});

test('generation defaults to plan-only and uses modality-specific routes', async () => {
  const records = [];
  const provider = createDiffusionProvider({ fetchImpl: fakeFetch(records) });
  await provider.generate('image', { prompt: 'fixture', model_path: 'sd15.gguf' });
  await provider.generate('video', { prompt: 'fixture', model_path: 'wan.gguf', execute: true });
  assert.equal(records[0].url, 'http://127.0.0.1:11830/v1/images/generations');
  assert.equal(JSON.parse(records[0].options.body).execute, false);
  assert.equal(records[1].url, 'http://127.0.0.1:11830/v1/videos/generations');
  assert.equal(JSON.parse(records[1].options.body).execute, true);
  assert.equal(records[0].options.method, 'POST');
});

test('invalid modalities are rejected before network access', async () => {
  const records = [];
  const provider = createDiffusionProvider({ fetchImpl: fakeFetch(records) });
  assert.throws(() => provider.generate('audio', {}), /diffusion_modality_invalid/);
  assert.equal(records.length, 0);
});
