'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');

const DEFAULT_ENDPOINT = 'http://127.0.0.1:11434';
const PROMPT = 'Write a concise technical explanation of a checksum-protected write-ahead log and why fsync matters.';

function endpointUrl(value) {
  const url = new URL(value || DEFAULT_ENDPOINT);
  const host = url.hostname.toLowerCase();
  if (!['127.0.0.1', 'localhost', '::1'].includes(host) ||
      !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      (url.pathname !== '/' && url.pathname !== '')) {
    throw new Error('inference_endpoint_not_loopback');
  }
  return url;
}

async function runBenchmark({ endpoint = DEFAULT_ENDPOINT, model, fetchImpl = fetch, warmups = 2, samples = 5, timeoutMs = 180000 } = {}) {
  if (typeof model !== 'string' || !model.trim()) throw new Error('inference_model_not_configured');
  if (!Number.isSafeInteger(warmups) || warmups < 0 || !Number.isSafeInteger(samples) || samples < 3) {
    throw new Error('inference_benchmark_sample_count_invalid');
  }
  const base = endpointUrl(endpoint);
  const request = async (route, body) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(new URL(route, base), {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });
      if (!response.ok) throw new Error('inference_http_' + response.status);
      return await response.json();
    } finally { clearTimeout(timer); }
  };
  const inventory = await request('/api/tags');
  const available = Array.isArray(inventory.models) && inventory.models.some(item =>
    item && (item.name === model || item.model === model));
  if (!available) throw new Error('inference_model_not_preinstalled');
  const invoke = async () => {
    const result = await request('/api/generate', { model, prompt: PROMPT, stream: false, keep_alive: '5m' });
    if (!result || result.done !== true || result.model !== model ||
        !Number.isSafeInteger(result.eval_count) || result.eval_count < 1 ||
        !Number.isFinite(result.eval_duration) || result.eval_duration <= 0 ||
        typeof result.response !== 'string' || !result.response.trim()) {
      throw new Error('inference_response_metrics_invalid');
    }
    return {
      generatedTokens: result.eval_count,
      generationDurationNs: result.eval_duration,
      responseSha256: crypto.createHash('sha256').update(result.response, 'utf8').digest('hex')
    };
  };
  for (let i = 0; i < warmups; i++) await invoke();
  const measured = [];
  for (let i = 0; i < samples; i++) measured.push(await invoke());
  const generatedTokens = measured.reduce((sum, item) => sum + item.generatedTokens, 0);
  const generationDurationNs = measured.reduce((sum, item) => sum + item.generationDurationNs, 0);
  const generatedTokensPerSecond = generatedTokens / (generationDurationNs / 1e9);
  if (!Number.isFinite(generatedTokensPerSecond) || generatedTokensPerSecond <= 0) {
    throw new Error('inference_throughput_measurement_invalid');
  }
  return {
    schema: 'heavenzfire.ollama-inference-benchmark.v1',
    benchmark: 'ollama-local-inference',
    measurement: 'Ollama eval_count divided by eval_duration from completed model-generation responses',
    endpoint: base.origin,
    transportScope: 'loopback-only',
    model,
    warmupRequests: warmups,
    measuredRequests: samples,
    successes: measured.length,
    failures: [],
    generatedTokens,
    generationDurationNs,
    generatedTokensPerSecond,
    samples: measured,
    responseHashes: measured.map(item => item.responseSha256),
    measuredAt: new Date().toISOString(),
    modelPulls: false,
    repositoryPulls: false,
    externalNetworkCalls: 0,
    spendUsd: 0
  };
}

async function main(argv) {
  const outIndex = argv.indexOf('--out');
  const out = outIndex >= 0 ? argv[outIndex + 1] : 'inference-benchmark.json';
  const result = await runBenchmark({
    endpoint: process.env.HF_INFER_OLLAMA_URL || DEFAULT_ENDPOINT,
    model: process.env.HF_INFER_OLLAMA_MODEL
  });
  fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
  process.stdout.write(JSON.stringify({
    benchmark: result.benchmark,
    model: result.model,
    measuredRequests: result.measuredRequests,
    generatedTokens: result.generatedTokens,
    generatedTokensPerSecond: result.generatedTokensPerSecond,
    modelPulls: false,
    spendUsd: 0
  }) + '\n');
}
if (require.main === module) main(process.argv.slice(2)).catch(error => {
  process.stderr.write(String(error.message || error) + '\n');
  process.exitCode = 1;
});
module.exports = { runBenchmark, endpointUrl };
