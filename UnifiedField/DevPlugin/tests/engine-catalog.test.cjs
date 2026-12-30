'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'engine-catalog.json'), 'utf8'));

test('catalog contains the twelve discovered private inference repositories', () => {
  assert.equal(catalog.schemaVersion, 1);
  assert.equal(catalog.engines.length, 12);
  assert.equal(new Set(catalog.engines.map(engine => engine.id)).size, 12);
  for (const engine of catalog.engines) {
    assert.match(engine.repository, /^HeavenzFire\/hf-inference-[a-z0-9-]+$/);
    assert.equal(engine.visibility, 'private');
    assert.match(engine.sourceCommit, /^[a-f0-9]{40}$/);
    assert.ok(Array.isArray(engine.sourceFiles) && engine.sourceFiles.length > 0);
  }
});

test('runtime adapters have loopback defaults and explicit capabilities', () => {
  for (const engine of catalog.engines.filter(item => item.kind === 'inference-runtime-adapter')) {
    const endpoint = new URL(engine.defaultEndpoint);
    assert.equal(endpoint.hostname, '127.0.0.1');
    assert.ok(['http:', 'https:'].includes(endpoint.protocol));
    assert.match(engine.endpointEnv, /^HF_INFER_[A-Z0-9_]+_URL$/);
    assert.ok(Array.isArray(engine.capabilities) && engine.capabilities.length > 0);
  }
});

test('supplied Muse is classified as a result validator, not an inference runtime', () => {
  const muse = catalog.engines.find(engine => engine.id === 'supplied-muse');
  assert.ok(muse);
  assert.equal(muse.kind, 'supplied-result-validator');
  assert.equal(muse.protocol, 'receipt-validation');
  assert.equal(Object.hasOwn(muse, 'defaultEndpoint'), false);
  assert.deepEqual(muse.capabilities, ['receipt-validation']);
});

test('catalog does not overclaim current runtime, weights, or CI availability', () => {
  assert.equal(catalog.policy.runtimeStatus, 'NOT_MEASURED');
  assert.equal(catalog.policy.modelWeightsStatus, 'NOT_VERIFIED');
  assert.equal(catalog.policy.ciStatus, 'NO_STATUS_CHECKS_RETURNED');
  for (const engine of catalog.engines.filter(item => item.kind === 'inference-runtime-adapter')) {
    assert.equal(engine.runtimeStatus, undefined);
  }
});

test('catalog contains no credential values or authorization headers', () => {
  const raw = fs.readFileSync(path.join(__dirname, '..', 'engine-catalog.json'), 'utf8');
  assert.doesNotMatch(raw, /Bearer\\s+[A-Za-z0-9._-]{12,}|gh[pousr]_[A-Za-z0-9_]{20,}|api[_-]?key\\s*[:=]\\s*["'][^"']+["']/i);
});
