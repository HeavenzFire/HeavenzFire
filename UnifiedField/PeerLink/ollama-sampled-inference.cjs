'use strict';

const { performance } = require('node:perf_hooks');

function normalizeBaseUrl(value, { allowRemote = false } = {}) {
  let raw = String(value || 'http://127.0.0.1:11434').trim();
  if (!raw.startsWith('http://') && !raw.startsWith('https://')) raw = 'http://' + raw;
  const url = new URL(raw);
  const host = url.hostname.toLowerCase();
  const loopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  if (url.username || url.password || url.search || url.hash) throw new Error('ollama_endpoint_url_credentials_or_query_forbidden');
  if (loopback) return url.origin;
  if (!allowRemote || url.protocol !== 'https:') throw new Error('remote_ollama_requires_explicit_https_opt_in');
  return url.origin;
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Number(sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)].toFixed(2));
}

function unavailable(reason, endpoint, model, assignments, probeFailures = 0) {
  return Object.freeze({ provider: 'ollama', endpoint, requestedModel: model, modelPresent: false,
    assignments, sampledAssignments: 0, inferenceRequests: 0, inferenceEvents: 0,
    inferenceFailures: 0, probeFailures, latencyMs: { p50: null, p95: null, max: null },
    available: false, reason, modelPullPerformed: false });
}

async function runSampledOllamaInference({ dots, baseUrl = process.env.HF_OLLAMA_URL || process.env.OLLAMA_HOST || 'http://127.0.0.1:11434',
  model = process.env.HF_PEERLINK_MODEL || process.env.OLLAMA_MODEL || 'qwen2.5:3b', sampleLimit = 100,
  concurrency = 4, timeoutMs = 10000, fetchImpl = globalThis.fetch } = {}) {
  if (!Array.isArray(dots)) throw new Error('inference_dots_must_be_array');
  if (!Number.isSafeInteger(sampleLimit) || sampleLimit < 1 || sampleLimit > 100) throw new Error('inference_sample_limit_invalid');
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 16) throw new Error('inference_concurrency_invalid');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 120000) throw new Error('inference_timeout_invalid');
  if (typeof fetchImpl !== 'function') throw new Error('fetch_unavailable');
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(model)) throw new Error('inference_model_name_invalid');
  const allowRemote = process.env.HF_OLLAMA_ALLOW_REMOTE === 'true';
  const bearerToken = process.env.HF_OLLAMA_BEARER_TOKEN || '';
  let endpoint;
  try {
    endpoint = normalizeBaseUrl(baseUrl, { allowRemote });
    const remote = !['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(endpoint).hostname.toLowerCase());
    if (remote && !bearerToken) throw new Error('remote_ollama_bearer_token_required');
  } catch { return unavailable('invalid_or_unauthorized_endpoint_configuration', null, model, dots.length, 1); }
  const authHeaders = bearerToken ? { Authorization: 'Bearer ' + bearerToken } : {};
  let tags;
  try {
    const response = await fetchImpl(endpoint + '/api/tags', { method: 'GET', redirect: 'error', headers: authHeaders, signal: AbortSignal.timeout(Math.min(timeoutMs, 10000)) });
    if (!response.ok) return unavailable('ollama_tags_http_' + response.status, endpoint, model, dots.length, 1);
    tags = await response.json();
  } catch (error) {
    return unavailable(error && error.name === 'TimeoutError' ? 'ollama_probe_timeout' : 'ollama_unavailable', endpoint, model, dots.length, 1);
  }
  const modelPresent = Array.isArray(tags && tags.models) && tags.models.some(item => item && (item.name === model || item.model === model));
  if (!modelPresent) return Object.freeze({ ...unavailable('configured_model_not_present', endpoint, model, dots.length), modelPresent: false });
  const sample = dots.slice(0, sampleLimit), latencies = [];
  let next = 0, inferenceEvents = 0, inferenceFailures = 0;
  async function runOne(dot) {
    const started = performance.now();
    try {
      const response = await fetchImpl(endpoint + '/api/generate', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
        headers: { 'Content-Type': 'application/json', ...authHeaders }, body: JSON.stringify({ model,
          prompt: 'Process this synthetic orchestration Dot. Dot ID: ' + String(dot.id) + '. Value: ' + String(dot.value ?? '') + '. Return a concise completion.',
          stream: false, options: { num_predict: 32 } }) });
      if (!response.ok) { inferenceFailures++; return; }
      const result = await response.json();
      if (!result || typeof result.response !== 'string' || !result.response.trim()) { inferenceFailures++; return; }
      inferenceEvents++; latencies.push(performance.now() - started);
    } catch { inferenceFailures++; }
  }
  async function worker() { while (true) { const index = next++; if (index >= sample.length) return; await runOne(sample[index]); } }
  await Promise.all(Array.from({ length: Math.min(concurrency, sample.length) }, () => worker()));
  return Object.freeze({ provider: 'ollama', endpoint, requestedModel: model, modelPresent: true,
    assignments: dots.length, sampledAssignments: sample.length, inferenceRequests: sample.length,
    inferenceEvents, inferenceFailures, probeFailures: 0,
    latencyMs: { p50: percentile(latencies, 0.5), p95: percentile(latencies, 0.95), max: latencies.length ? Number(Math.max(...latencies).toFixed(2)) : null },
    available: true, reason: inferenceFailures ? 'some_inference_requests_failed' : 'inference_completed', modelPullPerformed: false });
}

module.exports = { runSampledOllamaInference, normalizeBaseUrl };
