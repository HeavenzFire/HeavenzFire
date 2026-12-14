'use strict';

const { performance } = require('node:perf_hooks');
const { assertLoopbackUrl } = require('../EgressGateway/strict-local-policy.cjs');

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
}

async function runOllamaBenchmark({
  baseUrl = process.env.HF_OLLAMA_URL || 'http://127.0.0.1:11434',
  model = process.env.HF_PEERLINK_MODEL || 'qwen2.5:3b',
  workers = Number(process.env.HF_WORKER_BENCH_WORKERS || 5),
  tasks = Number(process.env.HF_WORKER_BENCH_TASKS || 20),
  timeoutMs = 120000,
  fetchImpl = fetch
} = {}) {
  const endpoint = assertLoopbackUrl(baseUrl, 'ollama_endpoint');
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(model)) throw new Error('benchmark_model_name_invalid');
  if (!Number.isSafeInteger(workers) || workers < 1 || workers > 64) throw new Error('benchmark_worker_count_invalid');
  if (!Number.isSafeInteger(tasks) || tasks < 1 || tasks > 500) throw new Error('benchmark_task_count_invalid');
  const root = endpoint.origin;
  const tagsResponse = await fetchImpl(root + '/api/tags', { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!tagsResponse.ok) throw new Error('ollama_tags_http_' + tagsResponse.status);
  const tags = await tagsResponse.json();
  const installed = Array.isArray(tags.models) && tags.models.some(item => item && (item.name === model || item.model === model));
  if (!installed) throw new Error('model_not_installed_no_pull_performed');

  const latencies = [], failures = [];
  let next = 0, tokenCount = 0, modelName = null;
  const started = performance.now();
  async function worker() {
    while (true) {
      const index = next++;
      if (index >= tasks) return;
      const requestStarted = performance.now();
      try {
        const response = await fetchImpl(root + '/api/generate', {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model, prompt: 'Return only the word READY. This is a synthetic local worker capacity probe.',
            stream: false, options: { num_predict: 8 }
          })
        });
        if (!response.ok) {
          failures.push({ task: index, code: 'ollama_generate_http_' + response.status });
          continue;
        }
        const result = await response.json();
        const latency = performance.now() - requestStarted;
        if (!result || typeof result.response !== 'string' || !result.response.trim()) {
          failures.push({ task: index, code: 'ollama_empty_response' });
          continue;
        }
        latencies.push(latency);
        tokenCount += Number.isFinite(result.eval_count) ? result.eval_count : 0;
        modelName = result.model || modelName;
      } catch (error) {
        failures.push({ task: index, code: error && error.name === 'TimeoutError' ? 'request_timeout' : 'request_failed' });
      }
    }
  }
  await Promise.all(Array.from({ length: workers }, () => worker()));
  const durationMs = performance.now() - started;
  const successes = latencies.length;
  return Object.freeze({
    benchmark: 'ollama-local-inference',
    endpoint: root,
    requestedModel: model,
    reportedModel: modelName,
    workers, tasks, successes, failures,
    durationMs: Math.round(durationMs),
    throughputTasksPerSecond: durationMs > 0 ? Number((successes * 1000 / durationMs).toFixed(3)) : 0,
    latencyMs: {
      p50: percentile(latencies, 0.50) === null ? null : Number(percentile(latencies, 0.50).toFixed(2)),
      p95: percentile(latencies, 0.95) === null ? null : Number(percentile(latencies, 0.95).toFixed(2)),
      mean: successes ? Number((latencies.reduce((a, b) => a + b, 0) / successes).toFixed(2)) : null
    },
    generatedTokens: tokenCount,
    generatedTokensPerSecond: durationMs > 0 ? Number((tokenCount * 1000 / durationMs).toFixed(3)) : 0,
    processRssBytes: process.memoryUsage().rss,
    privacy: 'synthetic prompt only; no prompts or model outputs persisted; loopback endpoint required',
    modelPullPerformed: false
  });
}

if (require.main === module) {
  runOllamaBenchmark().then(result => {
    process.stdout.write(JSON.stringify(result) + '\n');
    if (result.failures.length) process.exitCode = 1;
  }).catch(error => {
    process.stderr.write(JSON.stringify({ error: error.code || 'benchmark_failed', message: error.message }) + '\n');
    process.exitCode = 1;
  });
}
module.exports = { runOllamaBenchmark };
