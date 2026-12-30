'use strict';

const net = require('node:net');
const { canonical, sha256 } = require('./supplied-result-consumer.cjs');

function validateLiveInferenceReceipt(receipt, publicKeyPem) {
  const gap = reason => ({
    schema: 'heavenzfire.live-inference-throughput.v1',
    status: 'GAP', count: 0, requestsPerSecond: null,
    measurementDurationMs: null, runtime: null, modelId: null,
    verified: false, receiptSha256: null, reason
  });
  if (!receipt) return gap('no_live_runtime_receipt');
  if (typeof publicKeyPem !== 'string' || !publicKeyPem.includes('PUBLIC KEY')) return gap('live_receipt_public_key_not_configured');
  if (receipt.schema !== 'heavenzfire.live-inference-throughput.v1' || receipt.status !== 'MEASURED') return gap('live_receipt_schema_or_status_invalid');
  const { signature, ...unsigned } = receipt;
  if (typeof receipt.runtime !== 'string' || !receipt.runtime.trim() ||
      typeof receipt.modelId !== 'string' || !receipt.modelId.trim()) return gap('live_receipt_runtime_or_model_missing');
  let endpoint;
  try { endpoint = new URL(receipt.endpoint); } catch { return gap('live_receipt_endpoint_invalid'); }
  const host = endpoint.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const loopback = host === 'localhost' || host === '::1' || (net.isIP(host) === 4 && host.startsWith('127.'));
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash || !loopback) return gap('live_receipt_endpoint_not_loopback');
  const started = Date.parse(receipt.startedAt);
  const completed = Date.parse(receipt.completedAt);
  const duration = receipt.measurementDurationMs;
  const count = receipt.liveInferenceCount;
  if (!Number.isFinite(started) || !Number.isFinite(completed) || completed <= started ||
      !Number.isSafeInteger(duration) || duration <= 0 || Math.abs((completed - started) - duration) > 1000 ||
      !Number.isSafeInteger(count) || count <= 0 || !Array.isArray(receipt.samples) || receipt.samples.length !== count) {
    return gap('live_receipt_measurement_window_or_count_invalid');
  }
  const ids = new Set();
  for (const sample of receipt.samples) {
    if (!sample || typeof sample.requestId !== 'string' || !sample.requestId ||
        ids.has(sample.requestId) || sample.success !== true ||
        !Number.isFinite(sample.latencyMs) || sample.latencyMs <= 0 ||
        !Number.isSafeInteger(sample.tokenCount) || sample.tokenCount <= 0 ||
        !/^[a-f0-9]{64}$/.test(sample.outputSha256 || '')) return gap('live_receipt_sample_invalid');
    ids.add(sample.requestId);
  }
  const measuredRate = count / (duration / 1000);
  if (!Number.isFinite(receipt.requestsPerSecond) ||
      Math.abs(receipt.requestsPerSecond - measuredRate) > Math.max(0.000001, measuredRate * 0.000001)) {
    return gap('live_receipt_throughput_mismatch');
  }
  if (typeof signature !== 'string') return gap('live_receipt_signature_missing');
  let verified = false;
  try { verified = require('node:crypto').verify(null, Buffer.from(canonical(unsigned)), publicKeyPem, Buffer.from(signature, 'base64')); }
  catch { verified = false; }
  if (!verified) return gap('live_receipt_signature_invalid');
  return {
    schema: receipt.schema, status: 'MEASURED', count,
    requestsPerSecond: measuredRate, measurementDurationMs: duration,
    runtime: receipt.runtime, modelId: receipt.modelId,
    endpoint: endpoint.origin, verified: true,
    receiptSha256: sha256(canonical(receipt)), reason: null
  };
}

module.exports = { validateLiveInferenceReceipt };
