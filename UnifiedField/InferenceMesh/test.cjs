'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { assertLoopbackEndpoint, resolveEngine, resolveSuppliedBrain, buildRequest } = require('./registry.cjs');
const { canonical, verifySuppliedReceipt } = require('./supplied-receipt.cjs');

test('requires an explicit known engine and configured endpoint', () => {
  assert.throws(() => resolveEngine('missing', {}), /inference_engine_unknown/);
  assert.throws(() => resolveEngine('ollama', {}), /inference_endpoint_missing/);
});

test('loopback endpoints pass and non-loopback or credentialed endpoints fail closed', () => {
  assert.equal(assertLoopbackEndpoint('http://127.0.0.1:11434').hostname, '127.0.0.1');
  assert.equal(assertLoopbackEndpoint('http://[::1]:8080').hostname, '[::1]');
  assert.throws(() => assertLoopbackEndpoint('https://api.example.com'), /inference_endpoint_not_loopback/);
  assert.throws(() => assertLoopbackEndpoint('http://user:pass@127.0.0.1:8080'), /inference_endpoint_components_denied/);
});

test('routes only declared capabilities through loopback adapters', () => {
  const env = { HF_INFER_OLLAMA_URL: 'http://127.0.0.1:11434' };
  assert.equal(buildRequest('ollama', 'chat', { model: 'local', messages: [] }, env).url, 'http://127.0.0.1:11434/api/chat');
  assert.throws(() => buildRequest('whisper', 'chat', {}, { HF_INFER_WHISPER_URL: 'http://127.0.0.1:8081' }), /inference_capability_missing/);
});

test('GPT, Gemini, and Muse are supplied-result adapters, never remote callers', () => {
  for (const id of ['gpt-supplied', 'gemini-supplied', 'muse-supplied']) {
    assert.equal(resolveSuppliedBrain(id).networkCalls, false);
  }
  assert.throws(() => resolveSuppliedBrain('gpt'), /inference_supplied_brain_unknown/);
});

test('accepts a signed supplied receipt and rejects tampering', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const output = 'measured supplied brain result';
  const unsigned = {
    provider: 'Gemini',
    model: 'owner-supplied',
    output,
    outputHash: crypto.createHash('sha256').update(output).digest('hex'),
    assignments: 200,
    events: 2
  };
  const receipt = { ...unsigned, signature: crypto.sign(null, Buffer.from(canonical(unsigned)), privateKey).toString('base64') };
  const verified = verifySuppliedReceipt(receipt, publicKey.export({ type: 'spki', format: 'pem' }));
  assert.equal(verified.verified, true);
  assert.equal(verified.assignments, 200);
  assert.equal(verified.events, 2);
  assert.throws(() => verifySuppliedReceipt({ ...receipt, output: 'tampered' }, publicKey.export({ type: 'spki', format: 'pem' })), /inference_receipt_hash_mismatch/);
});
