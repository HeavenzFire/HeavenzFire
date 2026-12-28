'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const integration = require('./integration-adapters.cjs');

test('integration registry is complete, unique, and every surface has a typed adapter mapping', () => {
  const result = integration.inventory();
  assert.equal(result.schema, 'heavenzfire.integration-inventory.v1');
  assert.equal(result.counts.discovered, 18);
  assert.equal(result.counts.mapped, 18);
  assert.equal(result.counts.unmapped, 0);
  assert.equal(result.counts.adapter_live, 5);
  assert.equal(result.counts.excluded_pending_auth, 5);
  assert.equal(result.counts.pending_provisioning, 1);
  assert.equal(result.counts.pending_handler, 2);
  assert.equal(result.counts.branch_tested_not_loaded, 2);
  assert.equal(result.counts.branch_only_manual, 1);
  assert.equal(result.counts.orphaned_runtime_source_missing, 1);
  assert.equal(result.counts.policy_only_no_devices, 1);
  assert.equal(new Set(result.adapters.map(item => item.adapter_id)).size, 18);
  assert.ok(result.adapters.every(item => item.adapter_id && item.handler));
  const local = result.adapters.find(item => item.id === 'local-inference');
  assert.equal(local.endpoint, 'http://127.0.0.1:11820/v1/models');
  assert.equal(local.provider_endpoint, 'http://[::1]:11434');
});

test('local inference adapter uses two independent read-only routes and records all six phases', async () => {
  const records = [];
  const calls = [];
  const result = await integration.runLocalInferenceInventory({
    seed: 'ollama-test-seed',
    fetchImpl: async (url, options) => {
      calls.push({ route: 'api', url, method: options.method });
      return { ok: true, json: async () => ({ data: [{ id: 'ollama/llama3.2:3b', source_model: 'llama3.2:3b' }, { id: 'alias', source_model: 'llama3.2:3b' }], heavenzfire: { providers: { ollama: { ok: true, model_count: 1 } } } }) };
    },
    execFileImpl: async (command, args, options) => {
      calls.push({ route: 'cli', command, args });
      assert.equal(options.env.OLLAMA_HOST, 'http://[::1]:11434');
      return { stdout: 'NAME ID SIZE MODIFIED\nllama3.2:3b abc 2.0GB 2 days ago\n', stderr: '' };
    },
    appendLedger: async (type, entry) => records.push({ type, entry })
  });
  assert.equal(result.ok, true);
  assert.equal(result.ternary, 1);
  assert.equal(result.status, 'ready');
  assert.deepEqual(result.models, ['llama3.2:3b']);
  assert.equal(result.verification.route, 'inference-fabric-models-vs-ollama-cli-list');
  assert.equal(result.verification.independent, true);
  assert.equal(result.verification.agreement, true);
  assert.deepEqual(result.phase_sequence, ['validate_input','authorize','execute','verify','ledger','return']);
  assert.deepEqual(result.phases.map(phase => phase.phase), result.phase_sequence);
  assert.equal(result.ledger_complete, true);
  assert.equal(result.ledger_records_written, 7);
  assert.equal(records.length, 7);
  assert.ok(calls.every(call => call.route !== 'api' || call.url === 'http://127.0.0.1:11820/v1/models'));
  assert.ok(calls.every(call => call.route !== 'cli' || (call.command === 'ollama' && call.args[0] === 'list')));
  assert.equal(result.external_network_used, false);
  assert.equal(result.inference_generated, false);
});

test('healthy Ollama with no installed models is explicit unknown, not success', async () => {
  const result = await integration.runLocalInferenceInventory({
    fetchImpl: async () => ({ ok: true, json: async () => ({ data: [], heavenzfire: { providers: { ollama: { ok: true, model_count: 0 } } } }) }),
    execFileImpl: async () => ({ stdout: 'NAME ID SIZE MODIFIED\n', stderr: '' })
  });
  assert.equal(result.status, 'healthy_empty');
  assert.equal(result.ternary, 0);
  assert.equal(result.error_code, 'NO_MODELS_INSTALLED');
  assert.equal(result.verification.agreement, true);
  assert.equal(result.ok, false);
});

test('API/CLI model disagreement remains unknown', async () => {
  const result = await integration.runLocalInferenceInventory({
    fetchImpl: async () => ({ ok: true, json: async () => ({ data: [{ id: 'api-model', source_model: 'api-model' }], heavenzfire: { providers: { ollama: { ok: true, model_count: 1 } } } }) }),
    execFileImpl: async () => ({ stdout: 'NAME ID SIZE MODIFIED\ncli-model abc 2GB today\n', stderr: '' })
  });
  assert.equal(result.ternary, 0);
  assert.equal(result.error_code, 'MODEL_INVENTORY_DISAGREEMENT');
  assert.equal(result.verification.agreement, false);
});

test('missing independent CLI route never produces a positive grade', async () => {
  const result = await integration.runLocalInferenceInventory({
    fetchImpl: async () => ({ ok: true, json: async () => ({ data: [{ id: 'api-model', source_model: 'api-model' }], heavenzfire: { providers: { ollama: { ok: true, model_count: 1 } } } }) }),
    execFileImpl: async () => { throw Object.assign(new Error('ollama command missing'), { code: 'ENOENT' }); }
  });
  assert.equal(result.ternary, 0);
  assert.equal(result.error_code, 'INDEPENDENT_VERIFIER_UNAVAILABLE');
  assert.equal(result.verification.independent, false);
});

test('API failure returns an explicit typed error without external fallback', async () => {
  const result = await integration.runLocalInferenceInventory({
    fetchImpl: async () => ({ ok: false, status: 503 }),
    execFileImpl: async () => ({ stdout: 'NAME ID SIZE MODIFIED\n', stderr: '' })
  });
  assert.equal(result.ternary, 0);
  assert.equal(result.error_code, 'INFERENCE_FABRIC_UNAVAILABLE');
  assert.equal(result.external_network_used, false);
});

test('persistent ledger failure is surfaced as a typed error', async () => {
  const result = await integration.runLocalInferenceInventory({
    fetchImpl: async () => ({ ok: true, json: async () => ({ models: [] }) }),
    execFileImpl: async () => ({ stdout: 'NAME ID SIZE MODIFIED\n', stderr: '' }),
    appendLedger: async () => { throw new Error('ledger unavailable'); }
  });
  assert.equal(result.ok, false);
  assert.equal(result.error_code, 'LEDGER_APPEND_FAILED');
  assert.equal(result.ledger_complete, false);
});

test('IoT policy-only adapter denies scan/enroll and abstains without enrolled owner-authorized devices', async () => {
  const calls = [];
  const records = [];
  const deps = {
    callTool: async (name, args) => { calls.push({ name, args }); throw new Error('IoT handler must remain unreachable'); },
    appendLedger: async (type, entry) => records.push({ type, entry })
  };
  for (const operation of ['scan', 'enroll']) {
    const blocked = await integration.runIntegration('iot-policy-core', { operation, input: { device_id: 'synthetic-unenrolled-device' }, owner_override: true }, deps);
    assert.equal(blocked.error_code, 'INVALID_OPERATION');
    assert.equal(blocked.execution, null);
    assert.deepEqual(blocked.internal_calls, []);
  }
  const status = await integration.runIntegration('iot-policy-core', { operation: 'status', input: { device_id: 'synthetic-unenrolled-device' }, owner_override: true }, deps);
  assert.equal(status.error_code, 'NO_ENROLLED_DEVICES');
  assert.equal(status.gate_action, 'abstain');
  assert.equal(status.owner_authorized, false);
  assert.equal(status.execution, null);
  assert.deepEqual(status.internal_calls, []);
  assert.equal(status.ledger_complete, true);
  assert.equal(status.ledger_records_written, 7);
  assert.equal(calls.length, 0);
  assert.equal(records.length, 9);
});
