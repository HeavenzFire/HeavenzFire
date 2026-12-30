'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { canonical, sha256 } = require('./supplied-result-consumer.cjs');
const { validateLiveInferenceReceipt } = require('./live-throughput.cjs');

function signedReceipt() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const startedAt = '2026-12-29T00:00:00.000Z';
  const completedAt = '2026-12-29T00:00:02.000Z';
  const unsigned = {
    schema: 'heavenzfire.live-inference-throughput.v1',
    status: 'MEASURED',
    runtime: 'ollama',
    modelId: 'fixture-model@sha256:fixture',
    endpoint: 'http://127.0.0.1:11434',
    startedAt, completedAt,
    measurementDurationMs: 2000,
    liveInferenceCount: 2,
    requestsPerSecond: 1,
    samples: [
      { requestId: 'req-1', success: true, latencyMs: 500, tokenCount: 12, outputSha256: sha256('first') },
      { requestId: 'req-2', success: true, latencyMs: 600, tokenCount: 14, outputSha256: sha256('second') }
    ]
  };
  const signature = crypto.sign(null, Buffer.from(canonical(unsigned)), privateKey).toString('base64');
  return { receipt: { ...unsigned, signature }, publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString() };
}

test('accepts only signed loopback live samples with recomputed throughput', () => {
  const fixture = signedReceipt();
  const result = validateLiveInferenceReceipt(fixture.receipt, fixture.publicKey);
  assert.equal(result.status, 'MEASURED');
  assert.equal(result.count, 2);
  assert.equal(result.requestsPerSecond, 1);
  assert.equal(result.verified, true);
  assert.match(result.receiptSha256, /^[a-f0-9]{64}$/);
});

test('zero live samples remain an explicit gap and cannot become positive throughput', () => {
  const result = validateLiveInferenceReceipt(null, null);
  assert.equal(result.status, 'GAP');
  assert.equal(result.count, 0);
  assert.equal(result.requestsPerSecond, null);
  assert.equal(result.reason, 'no_live_runtime_receipt');
});

test('rejects remote endpoints and invalid signatures', () => {
  const fixture = signedReceipt();
  const remote = { ...fixture.receipt, endpoint: 'https://remote.example' };
  assert.equal(validateLiveInferenceReceipt(remote, fixture.publicKey).status, 'GAP');
  const tampered = { ...fixture.receipt, requestsPerSecond: 9 };
  assert.equal(validateLiveInferenceReceipt(tampered, fixture.publicKey).status, 'GAP');
});

test('requires a pinned public key and one successful sample per measured inference', () => {
  const fixture = signedReceipt();
  assert.equal(validateLiveInferenceReceipt(fixture.receipt, null).reason, 'live_receipt_public_key_not_configured');
  const { signature, ...body } = fixture.receipt;
  const incomplete = { ...body, samples: body.samples.slice(0, 1) };
  incomplete.signature = crypto.sign(null, Buffer.from(canonical(Object.fromEntries(Object.entries(incomplete).filter(([k]) => k !== 'signature')))), crypto.generateKeyPairSync('ed25519').privateKey).toString('base64');
  assert.equal(validateLiveInferenceReceipt(incomplete, fixture.publicKey).status, 'GAP');
});
