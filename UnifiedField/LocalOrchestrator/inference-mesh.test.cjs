'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createInferenceMesh } = require('./inference-mesh.cjs');
const { canonical, sha256 } = require('../InferenceMesh/supplied-receipt.cjs');

function makeReceipt({ provider = 'Gemini', prompt = 'please summarize', output = 'supplied and verified', nonce = crypto.randomUUID() } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const inputSha256 = sha256(prompt);
  const outputSha256 = sha256(output);
  const provenance = { inputSha256, outputSha256, modelId: 'gemini-2.5-pro', latencyMs: 812, tokenCount: 37 };
  const unsigned = { provider, model: 'Gemini 2.5 Pro', modelId: provenance.modelId, output,
    inputSha256, outputSha256, provenanceSha256: sha256(canonical(provenance)),
    latencyMs: provenance.latencyMs, tokenCount: provenance.tokenCount,
    assignments: 200, events: 2, nonce };
  return { publicPem, prompt, receipt: { ...unsigned,
    signature: crypto.sign(null, Buffer.from(canonical(unsigned)), privateKey).toString('base64') } };
}

test('requires an explicit engine and fails closed when its endpoint is absent', async () => {
  const mesh = createInferenceMesh({ env: {} });
  await assert.rejects(mesh.infer({ prompt: 'hello' }), /inference_engine_selection_required/);
  await assert.rejects(mesh.infer({ engine: 'vllm', prompt: 'hello' }), /inference_engine_endpoint_not_configured/);
});

test('probes and routes a selected Ollama engine only through loopback', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET' });
    if ((init.method || 'GET') === 'GET') return { ok: true, json: async () => ({ models: [{ name: 'local-model' }] }) };
    return { ok: true, json: async () => ({ model: 'local-model', message: { content: 'local answer' }, prompt_eval_count: 1, eval_count: 2 }) };
  };
  const mesh = createInferenceMesh({ env: {}, ollamaUrl: 'http://127.0.0.1:11434', fetchImpl });
  const result = await mesh.infer({ engine: 'ollama', prompt: 'hello' });
  assert.equal(result.inference, true);
  assert.equal(result.output, 'local answer');
  assert.equal(result.modelId, 'local-model');
  assert.equal(result.tokenCount, 3);
  assert.ok(result.latencyMs >= 0);
  assert.match(result.provenance.inputSha256, /^[a-f0-9]{64}$/);
  assert.match(result.provenance.outputSha256, /^[a-f0-9]{64}$/);
  assert.match(calls[0].url, /^http:\/\/127\.0\.0\.1:11434\/api\/tags$/);
  assert.match(calls[1].url, /^http:\/\/127\.0\.0\.1:11434\/api\/chat$/);
  assert.equal(mesh.snapshot().ledgerValid, true);
});

test('supports a separately configured vLLM-compatible loopback runtime', async () => {
  const fetchImpl = async (url, init = {}) => {
    if ((init.method || 'GET') === 'GET') return { ok: true, json: async () => ({ data: [{ id: 'vllm-model' }] }) };
    return { ok: true, json: async () => ({ model: 'vllm-model', choices: [{ message: { content: 'vllm answer' } }], usage: { total_tokens: 3 } }) };
  };
  const mesh = createInferenceMesh({ env: { HF_INFER_VLLM_URL: 'http://127.0.0.1:8000' }, fetchImpl });
  const result = await mesh.infer({ engine: 'vllm', prompt: 'hello' });
  assert.equal(result.engine, 'vllm');
  assert.equal(result.output, 'vllm answer');
  assert.equal(result.tokenCount, 3);
  assert.ok(result.latencyMs >= 0);
});

test('rejects non-loopback engine endpoints before any network request', () => {
  assert.throws(() => createInferenceMesh({ env: { HF_INFER_SGLANG_URL: 'https://inference.example.com' } }), /sglang_must_be_loopback_without_credentials/);
});

test('Gemini supplied receipts enforce SHA256 provenance, Ed25519, model metrics and distinct ledger counts', async () => {
  const fixture = makeReceipt();
  const mesh = createInferenceMesh({ env: { HF_INFERENCE_RECEIPT_PUBLIC_KEY: fixture.publicPem } });
  const result = await mesh.infer({ engine: 'gemini-supplied', prompt: fixture.prompt, receipt: fixture.receipt });
  assert.equal(result.inference, true);
  assert.equal(result.source, 'verified-supplied-result');
  assert.equal(result.output, fixture.receipt.output);
  assert.equal(result.modelId, 'gemini-2.5-pro');
  assert.equal(result.latencyMs, 812);
  assert.equal(result.tokenCount, 37);
  assert.equal(mesh.health().inferenceCount, 1);
  const snapshot = mesh.snapshot();
  assert.equal(snapshot.assignments.length, 1);
  assert.equal(snapshot.events.length, 1);
  assert.notEqual(snapshot.assignments, snapshot.events);
  assert.equal(snapshot.ledgerValid, true);
  await assert.rejects(mesh.infer({ engine: 'gpt-supplied', prompt: fixture.prompt, receipt: fixture.receipt }),
    /inference_receipt_provider_engine_mismatch/);
  await assert.rejects(mesh.infer({ engine: 'gemini-supplied', prompt: 'different input', receipt: fixture.receipt }),
    /inference_receipt_input_hash_mismatch/);
  await assert.rejects(mesh.infer({ engine: 'gemini-supplied', prompt: fixture.prompt, receipt: fixture.receipt }),
    /inference_receipt_replay_detected/);
});

test('supplied receipt rejects missing provenance metrics, wrong assignment/event counts and signature tampering', async () => {
  const fixture = makeReceipt();
  const mesh = createInferenceMesh({ env: { HF_INFERENCE_RECEIPT_PUBLIC_KEY: fixture.publicPem } });
  const altered = { ...fixture.receipt, tokenCount: 0 };
  await assert.rejects(mesh.infer({ engine: 'gemini-supplied', prompt: fixture.prompt, receipt: altered }),
    /inference_receipt_metrics_invalid/);
  const wrongCounts = { ...fixture.receipt, nonce: crypto.randomUUID(), assignments: 199 };
  await assert.rejects(mesh.infer({ engine: 'gemini-supplied', prompt: fixture.prompt, receipt: wrongCounts }),
    /inference_receipt_counts_invalid/);
  const badSignature = { ...fixture.receipt, nonce: crypto.randomUUID(), output: 'tampered' };
  await assert.rejects(mesh.infer({ engine: 'gemini-supplied', prompt: fixture.prompt, receipt: badSignature }),
    /inference_receipt_hash_mismatch/);
});

test('explicit failover probes the selected runtime kind and records one successful inference', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const target = String(url);
    calls.push({ target, method: init.method || 'GET' });
    if ((init.method || 'GET') === 'GET') {
      return target.includes(':11434')
        ? { ok: true, json: async () => ({ models: [{ name: 'ollama-model' }] }) }
        : { ok: true, json: async () => ({ data: [{ id: 'vllm-model' }] }) };
    }
    if (target.includes(':11434')) return { ok: false, status: 503, json: async () => ({}) };
    return { ok: true, json: async () => ({ model: 'vllm-model', choices: [{ message: { content: 'recovered' } }], usage: { total_tokens: 4 } }) };
  };
  const mesh = createInferenceMesh({
    env: { HF_INFER_VLLM_URL: 'http://127.0.0.1:8000' },
    ollamaUrl: 'http://127.0.0.1:11434',
    fetchImpl
  });
  const result = await mesh.infer({ engine: 'ollama', prompt: 'hello', allowFailover: true });
  assert.equal(result.inference, true);
  assert.equal(result.output, 'recovered');
  assert.equal(result.failover.from, 'ollama');
  assert.equal(result.failover.to, 'vllm');
  assert.equal(typeof result.failover.originalRequestId, 'string');
  assert.notEqual(result.failover.originalRequestId, result.requestId);
  assert.equal(mesh.health().inferenceCount, 1);
  assert.equal(mesh.snapshot().ledgerValid, true);
  assert.ok(calls.some(call => call.target === 'http://127.0.0.1:11434/api/tags'));
  assert.ok(calls.some(call => call.target === 'http://127.0.0.1:8000/v1/models'));
});

test('health exposes all locally discovered models without claiming their weight licenses', async () => {
  const mesh = createInferenceMesh({
    env: {},
    ollamaUrl: 'http://127.0.0.1:11434',
    fetchImpl: async () => ({ ok: true, json: async () => ({ models: [{ name: 'cached-open-model' }] }) })
  });
  await mesh.probe(['ollama']);
  const model = mesh.health().modelCatalog.find(item => item.engineId === 'ollama' && item.model === 'cached-open-model');
  assert.ok(model);
  assert.equal(model.openSourceVerified, false);
  assert.equal(model.downloadable, false);
});

test('catalog lists every requested engine family without claiming repo or model installation', () => {
  const mesh = createInferenceMesh({ env: {} });
  const ids = mesh.health().engines.map(item => item.id);
  for (const id of ['ollama','llama.cpp','vllm','sglang','tgi','localai','openai-compatible','transformers','onnx-runtime','whisper','embeddings','gpt-supplied','gemini-supplied','muse-supplied']) {
    assert.ok(ids.includes(id), 'missing ' + id);
  }
  assert.equal(mesh.health().engines.find(item => item.id === 'vllm').available, false);
});


test('probes configured local-runtime engines and excludes supplied-result adapters', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET' });
    return { ok: true, json: async () => ({ data: [{ id: 'cached-engine-model' }] }) };
  };
  const mesh = createInferenceMesh({
    env: {
      HF_INFER_VLLM_URL: 'http://127.0.0.1:8000',
      HF_INFER_TGI_URL: 'http://127.0.0.1:8080'
    },
    fetchImpl
  });
  const health = await mesh.probe();
  assert.equal(health.engines.find(item => item.id === 'vllm').available, true);
  assert.equal(health.engines.find(item => item.id === 'tgi').available, true);
  assert.ok(calls.some(call => call.url === 'http://127.0.0.1:8000/v1/models'));
  assert.ok(calls.some(call => call.url === 'http://127.0.0.1:8080/v1/models'));
  assert.equal(health.engines.find(item => item.id === 'gpt-supplied').available, true);
});


test('zero live inference is an explicit throughput GAP, not a PASS', () => {
  const mesh = createInferenceMesh({ env: {} });
  const gate = mesh.health().inferenceThroughput;
  assert.equal(gate.live.count, 0);
  assert.equal(gate.live.status, 'GAP');
  assert.equal(gate.supplied.count, 0);
  assert.equal(gate.supplied.status, 'NONE');
});

test('verified supplied Gemini results remain separate from live throughput', async () => {
  const fixture = makeReceipt();
  const mesh = createInferenceMesh({ env: { HF_INFERENCE_RECEIPT_PUBLIC_KEY: fixture.publicPem } });
  await mesh.infer({ engine: 'gemini-supplied', prompt: fixture.prompt, receipt: fixture.receipt });
  const gate = mesh.health().inferenceThroughput;
  assert.equal(gate.live.count, 0);
  assert.equal(gate.live.status, 'GAP');
  assert.equal(gate.supplied.count, 1);
  assert.equal(gate.supplied.status, 'RECORDED');
});

test('successful loopback inference alone clears the live throughput gate', async () => {
  const fetchImpl = async (url, init = {}) => (init.method || 'GET') === 'GET'
    ? { ok: true, json: async () => ({ models: [{ name: 'local-model' }] }) }
    : { ok: true, json: async () => ({ model: 'local-model', message: { content: 'live answer' }, prompt_eval_count: 1, eval_count: 2 }) };
  const mesh = createInferenceMesh({ env: {}, ollamaUrl: 'http://127.0.0.1:11434', fetchImpl });
  await mesh.infer({ engine: 'ollama', prompt: 'prove live inference' });
  const gate = mesh.health().inferenceThroughput;
  assert.equal(gate.live.count, 1);
  assert.equal(gate.live.status, 'PASS');
  assert.equal(gate.supplied.count, 0);
  assert.equal(gate.supplied.status, 'NONE');
});


test('bounded live benchmark requests 100 generated tokens and reports completion tokens separately', async () => {
  let requestBody;
  const fetchImpl = async (url, init = {}) => {
    if ((init.method || 'GET') === 'GET') {
      return { ok: true, json: async () => ({ data: [{ id: 'cached-model' }] }) };
    }
    requestBody = JSON.parse(init.body);
    return { ok: true, json: async () => ({
      model: 'cached-model',
      choices: [{ message: { content: 'measured local output' } }],
      usage: { prompt_tokens: 12, completion_tokens: 100, total_tokens: 112 }
    }) };
  };
  const mesh = createInferenceMesh({ env: { HF_INFER_OPENAI_COMPAT_URL: 'http://127.0.0.1:18080' }, fetchImpl });
  const result = await mesh.infer({ engine: 'openai-compatible', prompt: 'benchmark', maxTokens: 100 });
  assert.equal(requestBody.max_tokens, 100);
  assert.equal(result.tokenCount, 112);
  assert.equal(result.completionTokenCount, 100);
  assert.equal(result.inference, true);
  assert.ok(result.requestLatencyMs >= 0);
  assert.ok(result.latencyMs >= 0);
});
