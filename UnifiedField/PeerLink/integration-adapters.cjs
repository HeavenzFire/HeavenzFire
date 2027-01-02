'use strict';

const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const registry = require('../integrations/registry.json');

const execFileAsync = promisify(execFile);
const LOCAL_INFERENCE_ENDPOINT = 'http://127.0.0.1:11820/v1';
const LOCAL_OLLAMA_ENDPOINT = 'http://[::1]:11434';
const PHASE_SEQUENCE = Object.freeze(['validate_input', 'authorize', 'execute', 'verify', 'ledger', 'return']);

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function stableJSON(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  if (Array.isArray(value)) return '[' + value.map(stableJSON).join(',') + ']';
  if (!value || typeof value !== 'object') return JSON.stringify(String(value));
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableJSON(value[key])).join(',') + '}';
}

function inventory() {
  const adapters = registry.adapters.map(item => ({
    id: item.id, adapter_id: item.adapter_id || null, domain: item.domain,
    component: item.component, contract: item.contract, endpoint: item.endpoint || null,
    provider_endpoint: item.provider_endpoint || null, handler: item.handler || null,
    registry_status: item.status, adapter_status: item.adapter_status || 'unmapped',
    runtime_status: item.runtime_status || 'unknown', authorization: item.authorization || 'not_documented',
    verification_route: item.verification_route || null, notes: item.notes || ''
  }));
  const count = predicate => adapters.filter(predicate).length;
  const mapped = count(item => Boolean(item.adapter_id && item.handler));
  return {
    schema: 'heavenzfire.integration-inventory.v1',
    counts: {
      discovered: adapters.length,
      mapped,
      unmapped: adapters.length - mapped,
      adapter_live: count(item => /^live/.test(item.runtime_status)),
      excluded_pending_auth: count(item => item.adapter_status.startsWith('mapped_excluded')),
      pending_provisioning: count(item => item.adapter_status === 'mapped_pending_credentials'),
      pending_handler: count(item => item.adapter_status === 'mapped_pending_handler'),
      branch_tested_not_loaded: count(item => item.runtime_status === 'branch_tested_not_loaded'),
      branch_only_manual: count(item => item.runtime_status === 'branch_only_manual'),
      orphaned_runtime_source_missing: count(item => item.runtime_status === 'orphaned_runtime_source_missing'),
      policy_only_no_devices: count(item => item.runtime_status === 'policy_only_no_enrolled_devices')
    },
    adapters
  };
}

function parseCliModels(stdout) {
  const lines = String(stdout || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!lines.length) return [];
  const rows = /^NAME\s+/i.test(lines[0]) ? lines.slice(1) : lines;
  return rows.map(line => line.split(/\s+/)[0]).filter(name => name && name.toLowerCase() !== 'name').sort();
}

async function runLocalInferenceInventory(options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const execFileImpl = options.execFileImpl || execFileAsync;
  const appendLedger = options.appendLedger;
  const timeoutMs = Math.max(1000, Math.min(10000, Number(options.timeoutMs) || 3000));
  const inputHash = sha256(stableJSON({ adapter: 'local-inference', endpoint: LOCAL_INFERENCE_ENDPOINT, verifier: LOCAL_OLLAMA_ENDPOINT, operation: 'read-only-model-inventory' }));
  const seed = options.seed || sha256('heavenzfire.local-inference.v1|' + inputHash).slice(0, 32);
  const runId = sha256(inputHash + '|' + seed).slice(0, 24);
  const phases = [];
  let ledgerRecordsWritten = 0;
  let execution = { api_models: [], cli_models: [], api_ok: false, cli_ok: false, api_error: null, cli_error: null };
  let verification = { route: 'not-run', independent: false, agreement: false, ternary: 0, error_code: null };
  let ternary = 0;
  let errorCode = null;
  let gateAction = 'abstain';

  async function persist(type, record) {
    if (typeof appendLedger !== 'function') return;
    try { await appendLedger(type, record); ledgerRecordsWritten++; }
    catch (error) { throw Object.assign(new Error('integration_ledger_append_failed'), { code: 'LEDGER_APPEND_FAILED', cause: error }); }
  }

  async function phase(name, action) {
    const startedAt = new Date().toISOString();
    const startedMs = Date.now();
    let status = 'completed';
    let error = null;
    let value;
    try { value = await action(); }
    catch (caught) { status = 'failed'; error = caught; throw caught; }
    finally {
      const record = { schema: 'heavenzfire.integration-phase.v1', run_id: runId,
        sequence: phases.length + 1, phase: name, status, started_at: startedAt,
        finished_at: new Date().toISOString(), duration_ms: Date.now() - startedMs,
        input_hash: inputHash, seed, target_hash: sha256(LOCAL_INFERENCE_ENDPOINT),
        gate_action: gateAction, error_code: error ? (error.code || 'PHASE_ERROR') : null };
      phases.push(record);
      await persist('integration.phase.' + name, record);
    }
    return value;
  }

  try {
    await phase('validate_input', async () => {
      if (LOCAL_INFERENCE_ENDPOINT !== 'http://127.0.0.1:11820/v1') {
        throw Object.assign(new Error('local_inference_endpoint_not_loopback'), { code: 'INVALID_ENDPOINT' });
      }
      return true;
    });

    await phase('authorize', async () => {
      const url = new URL(LOCAL_INFERENCE_ENDPOINT);
      if (url.hostname !== '127.0.0.1' || url.protocol !== 'http:') {
        gateAction = 'deny';
        throw Object.assign(new Error('local_inference_requires_owner_loopback'), { code: 'SCOPE_DENIED' });
      }
      gateAction = 'continue';
      return true;
    });

    await phase('execute', async () => {
      const [apiResult, cliResult] = await Promise.allSettled([
        fetchImpl(LOCAL_INFERENCE_ENDPOINT + '/models', { method: 'GET', signal: AbortSignal.timeout(timeoutMs) }),
        execFileImpl('ollama', ['list'], { timeout: timeoutMs, windowsHide: true, encoding: 'utf8',
          env: { ...process.env, OLLAMA_HOST: LOCAL_OLLAMA_ENDPOINT } })
      ]);

      if (apiResult.status === 'fulfilled') {
        try {
          if (!apiResult.value || !apiResult.value.ok) throw Object.assign(new Error('ollama_api_http_error'), { code: 'OLLAMA_API_HTTP_ERROR' });
          const body = await apiResult.value.json();
          execution.api_models = [...new Set((Array.isArray(body.data) ? body.data : [])
            .map(model => String(model.source_model || model.id || '')).map(name => name.replace(/^ollama\//, '')).filter(Boolean))].sort();
          execution.provider_ok = body.heavenzfire?.providers?.ollama?.ok === true;
          execution.api_ok = true;
        } catch (error) {
          execution.api_error = error.code || 'OLLAMA_API_INVALID_RESPONSE';
        }
      } else execution.api_error = apiResult.reason && apiResult.reason.code || 'OLLAMA_API_UNAVAILABLE';

      if (cliResult.status === 'fulfilled') {
        execution.cli_models = parseCliModels(cliResult.value && cliResult.value.stdout);
        execution.cli_ok = true;
      } else execution.cli_error = cliResult.reason && cliResult.reason.code || 'OLLAMA_CLI_UNAVAILABLE';

      return execution;
    });

    await phase('verify', async () => {
      const apiHash = sha256(stableJSON(execution.api_models));
      const cliHash = sha256(stableJSON(execution.cli_models));
      const bothRoutesAvailable = execution.api_ok && execution.cli_ok && execution.provider_ok;
      const agreement = bothRoutesAvailable && apiHash === cliHash;
      verification = { route: 'inference-fabric-models-vs-ollama-cli-list', independent: bothRoutesAvailable, agreement,
        api_model_hash: apiHash, cli_model_hash: cliHash, ternary: agreement && execution.api_models.length > 0 ? 1 : 0,
        error_code: !execution.api_ok ? 'INFERENCE_FABRIC_UNAVAILABLE' : !execution.provider_ok ? 'OLLAMA_PROVIDER_UNAVAILABLE' :
          !execution.cli_ok ? 'INDEPENDENT_VERIFIER_UNAVAILABLE' : !agreement ? 'MODEL_INVENTORY_DISAGREEMENT' :
          execution.api_models.length === 0 ? 'NO_MODELS_INSTALLED' : null };
      ternary = verification.ternary;
      errorCode = verification.error_code;
      gateAction = ternary === 1 ? 'allow' : 'abstain';
      return verification;
    });

    await phase('ledger', async () => {
      await persist('integration.run.completed', {
        schema: 'heavenzfire.integration-run-ledger.v1', run_id: runId, adapter_id: 'local-inference',
        input_hash: inputHash, seed, ternary, gate_action: gateAction, verification,
        api_model_count: execution.api_models.length, cli_model_count: execution.cli_models.length,
        api_model_hash: sha256(stableJSON(execution.api_models)), cli_model_hash: sha256(stableJSON(execution.cli_models))
      });
      return true;
    });

    await phase('return', async () => true);
    return { schema: 'heavenzfire.integration-result.v1', ok: ternary === 1,
      adapter_id: 'local-inference', run_id: runId, input_hash: inputHash, seed,
      endpoint: LOCAL_INFERENCE_ENDPOINT, provider_endpoint: LOCAL_OLLAMA_ENDPOINT, status: ternary === 1 ? 'ready' :
        errorCode === 'NO_MODELS_INSTALLED' ? 'healthy_empty' : 'unknown',
      models: execution.api_models, model_count: execution.api_models.length,
      cli_model_count: execution.cli_models.length, execution_ok: execution.api_ok && execution.cli_ok,
      ternary, gate_action: gateAction, error_code: errorCode, verification,
      phases, phase_sequence: PHASE_SEQUENCE.slice(), ledger_recorded: ledgerRecordsWritten > 0,
      ledger_records_written: ledgerRecordsWritten, ledger_complete: ledgerRecordsWritten >= 7,
      external_network_used: false, inference_generated: false };
  } catch (error) {
    if (error.code === 'SCOPE_DENIED') gateAction = 'deny';
    else gateAction = 'abstain';
    return { schema: 'heavenzfire.integration-result.v1', ok: false,
      adapter_id: 'local-inference', run_id: runId, input_hash: inputHash, seed,
      status: 'error', models: execution.api_models, model_count: execution.api_models.length,
      execution_ok: false, ternary: error.code === 'SCOPE_DENIED' ? -1 : 0,
      gate_action: gateAction, error_code: error.code || 'INTEGRATION_ERROR',
      error: String(error.message || error).slice(0, 300), phases, phase_sequence: PHASE_SEQUENCE.slice(),
      ledger_recorded: ledgerRecordsWritten > 0, ledger_records_written: ledgerRecordsWritten,
      ledger_complete: false, external_network_used: false, inference_generated: false };
  }
}


const TARGET_BRANCH = 'feat/heavenzfire-forge-platform-20261227';

function resultSummary(value) {
  if (!value || typeof value !== 'object') return { type: typeof value };
  return {
    ok: value.ok === true, status: value.status ?? null, error_code: value.error_code ?? null,
    branch: value.branch ?? null, head: value.head ?? null, verified: value.verified ?? null,
    sequence: value.sequence ?? null, title: value.title ?? null,
    text_length: typeof value.text === 'string' ? value.text.length : null,
    model_count: value.model_count ?? null
  };
}

async function runIntegration(integrationId, options = {}, deps = {}) {
  const callTool = deps.callTool;
  const appendLedger = deps.appendLedger;
  const fetchImpl = deps.fetchImpl || fetch;
  const operation = options.operation || 'status';
  const input = options.input && typeof options.input === 'object' && !Array.isArray(options.input) ? options.input : {};
  const inputHash = sha256(stableJSON({ integration_id: integrationId, operation, input, owner_override: options.owner_override || null }));
  const seed = options.seed || sha256('heavenzfire.integration-run.v1|' + inputHash).slice(0, 32);
  const runId = sha256(inputHash + '|' + seed).slice(0, 24);
  const adapter = registry.adapters.find(item => item.id === integrationId);
  const phases = [];
  const internalCalls = [];
  let ledgerRecordsWritten = 0;
  let execution = null;
  let verification = { route: 'not-run', independent: false, agreement: false };
  let ternary = 0;
  let errorCode = null;
  let gateAction = 'abstain';
  let authorizationAllowed = false;
  let ownerOverride = { applied: false, ternary: null, reason: null };
  let executionStarted = false;

  async function persist(type, record) {
    if (typeof appendLedger !== 'function') return;
    try { await appendLedger(type, record); ledgerRecordsWritten++; }
    catch (error) { throw Object.assign(new Error('integration_ledger_append_failed'), { code: 'LEDGER_APPEND_FAILED', cause: error }); }
  }

  async function phase(name, action) {
    const startedAt = new Date().toISOString();
    const startedMs = Date.now();
    let status = 'completed';
    let caught = null;
    try { return await action(); }
    catch (error) { status = 'failed'; caught = error; throw error; }
    finally {
      const record = { schema: 'heavenzfire.integration-phase.v1', run_id: runId,
        sequence: phases.length + 1, phase: name, status, started_at: startedAt,
        finished_at: new Date().toISOString(), duration_ms: Date.now() - startedMs,
        input_hash: inputHash, seed, gate_action: gateAction,
        verification_route: verification.route, error_code: caught ? (caught.code || 'PHASE_ERROR') : errorCode };
      phases.push(record);
      await persist('integration.phase.' + name, record);
    }
  }

  async function internalCall(name, args = {}) {
    if (typeof callTool !== 'function') throw Object.assign(new Error('internal_tool_dispatch_unavailable'), { code: 'INTERNAL_TOOL_UNAVAILABLE' });
    const callId = sha256(runId + '|' + name + '|' + internalCalls.length).slice(0, 20);
    const argsHash = sha256(stableJSON(args));
    await persist('integration.internal_call.started', { schema: 'heavenzfire.integration-internal-call.v1',
      run_id: runId, call_id: callId, tool: name, input_hash: argsHash, seed });
    const startedAt = new Date().toISOString();
    try {
      const value = await callTool(name, args);
      const summary = resultSummary(value);
      const outputHash = sha256(stableJSON(summary));
      internalCalls.push({ tool: name, call_id: callId, input_hash: argsHash, output_hash: outputHash, summary });
      await persist('integration.internal_call.completed', { schema: 'heavenzfire.integration-internal-call.v1',
        run_id: runId, call_id: callId, tool: name, input_hash: argsHash, output_hash: outputHash,
        summary, started_at: startedAt, finished_at: new Date().toISOString(), status: 'completed' });
      return value;
    } catch (error) {
      await persist('integration.internal_call.failed', { schema: 'heavenzfire.integration-internal-call.v1',
        run_id: runId, call_id: callId, tool: name, input_hash: argsHash,
        error_code: error.code || 'INTERNAL_TOOL_ERROR', finished_at: new Date().toISOString() });
      throw error;
    }
  }

  try {
    await phase('validate_input', async () => {
      if (!adapter || !adapter.adapter_id || !adapter.handler) throw Object.assign(new Error('integration_id_not_registered'), { code: 'UNKNOWN_INTEGRATION' });
      if (!['status', 'browse'].includes(operation)) throw Object.assign(new Error('unsupported_integration_operation'), { code: 'INVALID_OPERATION' });
      if (integrationId === 'web-observer' && (operation !== 'browse' || typeof input.url !== 'string' || !input.url.trim())) {
        throw Object.assign(new Error('web_observer_browse_requires_url'), { code: 'INVALID_INPUT' });
      }
      return true;
    });

    await phase('authorize', async () => {
      if (adapter.adapter_status.startsWith('mapped_excluded')) {
        errorCode = 'EXCLUDED_PENDING_AUTHORIZATION';
        gateAction = 'deny';
        authorizationAllowed = false;
        return false;
      }
      if (adapter.adapter_status === 'mapped_pending_credentials') errorCode = 'CREDENTIALS_NOT_PROVISIONED';
      else if (adapter.adapter_status === 'mapped_pending_handler') errorCode = 'HANDLER_NOT_IMPLEMENTED';
      else if (adapter.adapter_status === 'mapped_branch_tested') errorCode = 'RUNTIME_NOT_LOADED';
      else if (adapter.adapter_status === 'mapped_branch_only_manual') errorCode = 'MANUAL_OWNER_INVOKED_ONLY';
      else if (adapter.adapter_status === 'mapped_policy_only') errorCode = 'NO_ENROLLED_DEVICES';
      else if (adapter.adapter_status === 'mapped_pending_source_recovery') errorCode = 'ORPHANED_RUNTIME_SOURCE_MISSING';
      else if (!(adapter.adapter_status === 'implemented' || adapter.adapter_status.startsWith('mapped_existing'))) errorCode = 'ADAPTER_NOT_ACTIVE';
      if (errorCode) { gateAction = 'abstain'; authorizationAllowed = false; return false; }
      authorizationAllowed = true;
      gateAction = 'continue';
      return true;
    });

    await phase('execute', async () => {
      if (!authorizationAllowed) return null;
      executionStarted = true;
      if (integrationId === 'local-inference') {
        execution = await internalCall('local_inference_status', {});
      } else if (integrationId === 'github') {
        const workspace = await internalCall('git_workspace_status', {});
        const command = await internalCall('run_command', {
          cwd: process.cwd(),
          command: 'git rev-parse --abbrev-ref HEAD; git rev-parse HEAD'
        });
        execution = { workspace, command };
      } else if (integrationId === 'web-observer') {
        const primary = await internalCall('web_browse', { url: input.url });
        const secondary = await internalCall('web_fetch', { url: input.url });
        execution = { primary, secondary };
      } else if (integrationId === 'shared-task-ledger') {
        const primary = await internalCall('integrity_verify', {});
        const secondary = await internalCall('integrity_status', {});
        execution = { primary, secondary };
      } else if (integrationId === 'orloj') {
        const primary = await internalCall('heavenzfire_status', {});
        const response = await fetchImpl('http://127.0.0.1:18797/health', { method: 'GET', signal: AbortSignal.timeout(3000) });
        const secondary = response && response.ok ? await response.json() : { ok: false, status: response && response.status || null };
        await persist('integration.internal_call.completed', {
          schema: 'heavenzfire.integration-internal-call.v1', run_id: runId,
          call_id: sha256(runId + '|orloj-loopback-health').slice(0, 20), tool: 'loopback_http_health',
          input_hash: sha256('http://127.0.0.1:18797/health'), output_hash: sha256(stableJSON(resultSummary(secondary))),
          summary: resultSummary(secondary), status: 'completed'
        });
        execution = { primary, secondary };
      } else {
        errorCode = 'HANDLER_NOT_IMPLEMENTED';
        gateAction = 'abstain';
      }
      return execution;
    });

    await phase('verify', async () => {
      if (!authorizationAllowed || !executionStarted) {
        ternary = gateAction === 'deny' ? -1 : 0;
        verification = { route: 'authorization_or_handler_registry', independent: false, agreement: false };
        return verification;
      }
      if (integrationId === 'local-inference') {
        verification = { route: 'inference-fabric-models-vs-ollama-cli-list',
          independent: execution.verification && execution.verification.independent === true,
          agreement: execution.verification && execution.verification.agreement === true };
        ternary = execution.ternary === 1 && verification.independent && verification.agreement ? 1 : 0;
        errorCode = ternary === 1 ? null : (execution.error_code || 'INDEPENDENT_VERIFICATION_UNAVAILABLE');
      } else if (integrationId === 'github') {
        const branch = execution.workspace && execution.workspace.branch;
        const head = execution.workspace && execution.workspace.head;
        const stdout = String(execution.command && execution.command.stdout || '');
        const lines = stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        const independentMatch = lines[0] === branch && lines[1] === head;
        const clean = Number(execution.workspace && execution.workspace.tracked_dirty_count) === 0;
        const targetBranch = branch === TARGET_BRANCH;
        verification = { route: 'git_workspace_status-vs-git-rev-parse', independent: true,
          agreement: independentMatch, target_branch: targetBranch, clean };
        ternary = independentMatch && clean && targetBranch ? 1 : 0;
        errorCode = ternary === 1 ? null : 'WORKTREE_NOT_CLEAN_OR_TARGET_BRANCH_MISMATCH';
      } else if (integrationId === 'web-observer') {
        const a = execution.primary || {}, b = execution.secondary || {};
        const agreement = a.ok === true && b.status >= 200 && b.status < 400 &&
          typeof a.text === 'string' && a.text.trim().length > 0 &&
          typeof b.text === 'string' && b.text.trim().length > 0 &&
          String(a.url || input.url) === String(b.url || input.url);
        verification = { route: 'web_browse-vs-web_fetch', independent: true, agreement,
          primary_status: a.status ?? null, secondary_status: b.status ?? null };
        ternary = agreement ? 1 : 0;
        errorCode = agreement ? null : 'BROWSE_FETCH_DISAGREEMENT';
      } else if (integrationId === 'shared-task-ledger') {
        const a = execution.primary || {}, b = execution.secondary || {};
        const agreement = a.verified === true && b.verified === true;
        verification = { route: 'integrity_verify-vs-integrity_status', independent: true, agreement,
          verify_sequence: a.sequence ?? null, status_sequence: b.sequence ?? null };
        ternary = agreement ? 1 : 0;
        errorCode = agreement ? null : 'INTEGRITY_VERIFICATION_FAILED';
      } else if (integrationId === 'orloj') {
        const a = execution.primary || {}, b = execution.secondary || {};
        const orchestratorOnline = a.orchestrator && a.orchestrator.status === 'online';
        const agreement = orchestratorOnline && b.ok === true;
        verification = { route: 'heavenzfire_status-vs-loopback-health', independent: true, agreement };
        ternary = agreement ? 1 : 0;
        errorCode = agreement ? null : 'ORCHESTRATOR_HEALTH_DISAGREEMENT';
      }
      gateAction = ternary === 1 ? 'allow' : ternary === -1 ? 'deny' : 'abstain';
      return verification;
    });

    if (authorizationAllowed && executionStarted && deps.ownerAuthenticated === true && options.owner_override &&
        [-1, 0, 1].includes(options.owner_override.ternary) &&
        typeof options.owner_override.reason === 'string' && options.owner_override.reason.trim()) {
      ownerOverride = { applied: true, ternary: options.owner_override.ternary,
        reason: options.owner_override.reason.trim().slice(0, 300) };
      ternary = ownerOverride.ternary;
      gateAction = 'owner_override';
      errorCode = null;
    }

    await phase('ledger', async () => {
      await persist('integration.run.completed', {
        schema: 'heavenzfire.integration-run-ledger.v1', run_id: runId, integration_id: integrationId,
        input_hash: inputHash, seed, ternary, gate_action: gateAction, owner_override: ownerOverride,
        verification, error_code: errorCode, output_hash: sha256(stableJSON(resultSummary(execution))),
        internal_calls: internalCalls.map(call => ({ tool: call.tool, call_id: call.call_id,
          input_hash: call.input_hash, output_hash: call.output_hash }))
      });
      return true;
    });

    await phase('return', async () => true);
    return { schema: 'heavenzfire.integration-result.v1', ok: ternary === 1,
      integration_id: integrationId, adapter_id: adapter.adapter_id, handler: adapter.handler,
      run_id: runId, input_hash: inputHash, seed, operation, ternary, effective_ternary: ternary,
      gate_action: gateAction, owner_override: ownerOverride, error_code: errorCode,
      verification, execution, internal_calls: internalCalls, phases, phase_sequence: PHASE_SEQUENCE.slice(),
      ledger_recorded: ledgerRecordsWritten > 0, ledger_records_written: ledgerRecordsWritten,
      ledger_complete: ledgerRecordsWritten >= 7, external_network_used: integrationId === 'web-observer',
      owner_authorized: authorizationAllowed };
  } catch (error) {
    gateAction = error.code === 'EXCLUDED_PENDING_AUTHORIZATION' || error.code === 'SCOPE_DENIED' ? 'deny' : 'abstain';
    return { schema: 'heavenzfire.integration-result.v1', ok: false,
      integration_id: integrationId, adapter_id: adapter && adapter.adapter_id || null,
      run_id: runId, input_hash: inputHash, seed, operation, ternary: gateAction === 'deny' ? -1 : 0,
      effective_ternary: gateAction === 'deny' ? -1 : 0, gate_action: gateAction,
      owner_override: ownerOverride, error_code: error.code || 'INTEGRATION_ERROR',
      error: String(error.message || error).slice(0, 300), verification, execution,
      internal_calls: internalCalls, phases, phase_sequence: PHASE_SEQUENCE.slice(),
      ledger_recorded: ledgerRecordsWritten > 0, ledger_records_written: ledgerRecordsWritten,
      ledger_complete: false, external_network_used: integrationId === 'web-observer',
      owner_authorized: authorizationAllowed };
  }
}


module.exports = { inventory, runLocalInferenceInventory, runIntegration, parseCliModels, PHASE_SEQUENCE, LOCAL_INFERENCE_ENDPOINT, LOCAL_OLLAMA_ENDPOINT, TARGET_BRANCH };
