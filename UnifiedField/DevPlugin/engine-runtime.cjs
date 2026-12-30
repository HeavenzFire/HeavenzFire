'use strict';

const crypto = require('node:crypto');

const ENGINES = Object.freeze({
  ollama: { env: 'HF_INFER_OLLAMA_URL', base: 'http://127.0.0.1:11434', kind: 'ollama' },
  'llama-cpp': { env: 'HF_INFER_LLAMA_CPP_URL', base: 'http://127.0.0.1:8080', kind: 'openai' },
  vllm: { env: 'HF_INFER_VLLM_URL', base: 'http://127.0.0.1:8000', kind: 'openai' },
  sglang: { env: 'HF_INFER_SGLANG_URL', base: 'http://127.0.0.1:30000', kind: 'openai' },
  transformers: { env: 'HF_INFER_TRANSFORMERS_URL', base: 'http://127.0.0.1:8001', kind: 'openai' },
  tgi: { env: 'HF_INFER_TGI_URL', base: 'http://127.0.0.1:8080', kind: 'openai' },
  localai: { env: 'HF_INFER_LOCALAI_URL', base: 'http://127.0.0.1:8080', kind: 'openai' },
  'onnx-runtime': { env: 'HF_INFER_ONNX_URL', base: 'http://127.0.0.1:8002', kind: 'openai' },
  embeddings: { env: 'HF_INFER_EMBEDDINGS_URL', base: 'http://127.0.0.1:8003', kind: 'openai' },
  'openai-compatible': { env: 'HF_INFER_OPENAI_COMPAT_URL', base: 'http://127.0.0.1:8000', kind: 'openai' }
});

function resolveEndpoint(id, env = process.env) {
  const spec = ENGINES[id];
  if (!spec) throw new Error('engine_not_executable');
  const raw = env[spec.env] || spec.base;
  let url;
  try { url = new URL(raw); } catch { throw new Error('engine_endpoint_invalid'); }
  const host = url.hostname.toLowerCase().replace(/^\\[|\\]$/g, '');
  const loopback = host === '127.0.0.1' || host === '::1';
  if (!loopback || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('engine_endpoint_must_be_loopback');
  }
  return url.origin;
}

async function request(url, init = {}, timeoutMs = 5000, fetchImpl = fetch) {
  const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error('engine_http_' + response.status);
  return payload;
}

async function probeEngine(id, options = {}) {
  const spec = ENGINES[id];
  if (!spec || spec.kind === 'whisper') throw new Error('engine_probe_protocol_not_supported');
  const base = resolveEndpoint(id, options.env);
  const path = spec.kind === 'ollama' ? '/api/tags' : '/v1/models';
  const payload = await request(new URL(path, base), {}, options.timeoutMs || 5000, options.fetchImpl || fetch);
  const models = spec.kind === 'ollama'
    ? (Array.isArray(payload.models) ? payload.models.map(x => x.name || x.model).filter(Boolean) : [])
    : (Array.isArray(payload.data) ? payload.data.map(x => x.id).filter(Boolean) : []);
  return { engine: id, reachable: true, modelCount: models.length, models };
}

async function performInference({ engine, task = 'chat', model, prompt, input, env, timeoutMs, fetchImpl }) {
  const spec = ENGINES[engine];
  if (!spec) throw new Error('engine_not_executable');
  if (!['chat', 'embeddings'].includes(task)) throw new Error('task_not_supported_by_execution_slice');
  if (engine === 'onnx-runtime' && task !== 'embeddings') throw new Error('engine_capability_not_supported');
  const base = resolveEndpoint(engine, env || process.env);
  const doFetch = fetchImpl || fetch;
  const timeout = timeoutMs || 120000;
  if (spec.kind === 'ollama') {
    if (task === 'chat') {
      if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('prompt_required');
      const p = await request(new URL('/api/chat', base), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], stream: false }) }, timeout, doFetch);
      const output = p.message && p.message.content;
      if (typeof output !== 'string' || !output.trim()) throw new Error('engine_output_invalid');
      return { engine, model: p.model || model, task, output, usage: { promptTokens: p.prompt_eval_count ?? null, completionTokens: p.eval_count ?? null } };
    }
    if (!(typeof input === 'string' || Array.isArray(input))) throw new Error('embedding_input_required');
    const p = await request(new URL('/api/embed', base), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, input }) }, timeout, doFetch);
    if (!Array.isArray(p.embeddings)) throw new Error('engine_output_invalid');
    return { engine, model: p.model || model, task, output: p.embeddings };
  }
  if (task === 'chat') {
    if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('prompt_required');
    const p = await request(new URL('/v1/chat/completions', base), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], stream: false }) }, timeout, doFetch);
    const output = p.choices && p.choices[0] && p.choices[0].message && p.choices[0].message.content;
    if (typeof output !== 'string' || !output.trim()) throw new Error('engine_output_invalid');
    return { engine, model: p.model || model, task, output, usage: p.usage || null };
  }
  if (!(typeof input === 'string' || Array.isArray(input))) throw new Error('embedding_input_required');
  const p = await request(new URL('/v1/embeddings', base), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, input }) }, timeout, doFetch);
  if (!Array.isArray(p.data)) throw new Error('engine_output_invalid');
  return { engine, model: p.model || model, task, output: p.data.map(x => x.embedding) };
}

let activeInference = 0;
const MAX_ACTIVE_INFERENCE = 1;
async function inferEngine(args) {
  if (activeInference >= MAX_ACTIVE_INFERENCE) throw new Error('inference_capacity_full');
  activeInference += 1;
  try { return await performInference(args); }
  finally { activeInference -= 1; }
}

function digestOutput(output) {
  return crypto.createHash('sha256').update(typeof output === 'string' ? output : JSON.stringify(output)).digest('hex');
}

module.exports = { ENGINES, resolveEndpoint, probeEngine, inferEngine, digestOutput };
