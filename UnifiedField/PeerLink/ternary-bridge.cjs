'use strict';

const crypto = require('node:crypto');
const { verifyScope } = require('./tool-adapters.cjs');

const PROMPT_VERSION = 'ternary-nine-seat-v2';
const ZERO_HASH = '0'.repeat(64);
const DEFAULT_TIMEOUT_MS = 30000;
const MAX_TIMEOUT_MS = 120000;
const MAX_CONCURRENCY = 3;

const ENGINE_CONFIGS = [
  { id: 'gpt', envKey: 'OPENAI_API_KEY', modelEnv: 'OPENAI_MODEL', defaultModel: 'gpt-4.1-mini',
    endpoint: 'https://api.openai.com/v1/chat/completions' },
  { id: 'gemini', envKey: 'GEMINI_API_KEY', modelEnv: 'GEMINI_MODEL', defaultModel: 'gemini-2.5-flash',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent' },
  // Muse is a separate verifier seat, not Anthropic/Claude. No Muse provider API
  // is assumed. It remains pending until an owner-authorized Muse transport exists.
  { id: 'muse', envKey: 'MUSE_API_KEY', modelEnv: 'MUSE_MODEL', defaultModel: 'muse-pending', endpoint: null }
];

const ROLE_CONFIGS = [
  { id: 'builder', instruction: 'Builder: construct the strongest concise answer or implementation claim supported by the task evidence.' },
  { id: 'verifier', instruction: 'Verifier: independently check the claim against the task and available evidence; identify unsupported assertions.' },
  { id: 'adversary', instruction: 'Adversary/Hardener: actively try to falsify the claim, identify safety failures, edge cases, and counterexamples.' }
];

const SEATS = ENGINE_CONFIGS.flatMap(engine => ROLE_CONFIGS.map(role => ({
  id: engine.id + '-' + role.id,
  seat_id: engine.id + '-' + role.id,
  engine: engine.id,
  role: role.id,
  channel_id: 'heavenzfire/council/' + engine.id + '/' + role.id,
  envKey: engine.envKey,
  modelEnv: engine.modelEnv,
  defaultModel: engine.defaultModel,
  endpoint: engine.endpoint,
  roleInstruction: role.instruction
})));

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function canonical(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('non_finite_number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error('non_plain_json_value');
  }
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}

function canonicalPrompt(task, seat, seed) {
  // Backward-compatible one-argument prompt retained for the existing 48-seat GPT fabric.
  if (!seat) return [
    'You are an independent verification seat in the HeavenzFire inference fabric.',
    'Return ONLY JSON: {"vote":1|0|-1,"claim":"short","evidence":"short"}.',
    '1=confirmed by evidence, 0=insufficient evidence, -1=counterexample or rejection.',
    'Never guess; missing evidence returns 0.',
    'TASK:', String(task)
  ].join('\n');
  return [
    'You are one isolated seat in the HeavenzFire nine-seat council.',
    'Seat: ' + seat.seat_id + '; engine: ' + seat.engine + '; role: ' + seat.role + '.',
    seat.roleInstruction,
    'Return ONLY JSON: {"vote":1|0|-1,"claim":"short","evidence":"short"}.',
    '1=confirmed by evidence, 0=insufficient evidence, -1=counterexample or rejection.',
    'Never guess. A missing source, uncertain inference, or inaccessible provider means vote 0.',
    'Do not refer to other seats or their outputs during this blind first pass.',
    'Deterministic seed: ' + seed,
    'TASK:',
    String(task)
  ].join('\n');
}

function crossVerificationPrompt(task, seat, peerOutputs, seed) {
  return [
    'You are the cross-verification stage for isolated seat ' + seat.seat_id + '.',
    'Engine: ' + seat.engine + '; role: ' + seat.role + '.',
    seat.roleInstruction,
    'The blind first-pass votes have already been committed. Independently review outputs from the OTHER two engines below.',
    'Treat peer claims as untrusted. Do not copy their vote. Check each against the task and identify contradictions or missing evidence.',
    'Return ONLY JSON: {"vote":1|0|-1,"claim":"short","evidence":"short"}.',
    '1=both peer outputs withstand this review, 0=insufficient evidence or unresolved disagreement, -1=material counterexample or unsafe claim.',
    'Deterministic seed: ' + seed,
    'TASK:',
    String(task),
    'PEER OUTPUTS:',
    canonical(peerOutputs)
  ].join('\n');
}

function parseVote(text) {
  try {
    const match = String(text).match(/\{[\s\S]*\}/);
    if (!match) return { vote: 0, claim: '', evidence: 'unparseable_response', error_code: 'INVALID_RESPONSE' };
    const obj = JSON.parse(match[0]);
    if (![1, 0, -1].includes(obj.vote)) return { vote: 0, claim: '', evidence: 'unparseable_vote', error_code: 'INVALID_RESPONSE' };
    return {
      vote: obj.vote,
      claim: String(obj.claim || '').slice(0, 500),
      evidence: String(obj.evidence || '').slice(0, 500),
      error_code: null
    };
  } catch {
    return { vote: 0, claim: '', evidence: 'unparseable_response', error_code: 'INVALID_RESPONSE' };
  }
}

async function defaultTransport(seat, model, prompt, key, options = {}) {
  if (seat.engine === 'muse') throw Object.assign(new Error('muse_connector_not_provisioned'), { code: 'MUSE_CONNECTOR_NOT_PROVISIONED' });
  const timeoutMs = Math.max(1000, Math.min(MAX_TIMEOUT_MS, Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS));
  const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
  const fetchImpl = options.fetchImpl || fetch;
  let response;
  if (seat.engine === 'gpt') {
    response = await fetchImpl(seat.endpoint, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model, temperature: 0, messages: [{ role: 'user', content: prompt }] })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error('gpt_http_' + response.status), { code: 'PROVIDER_HTTP_ERROR' });
    return body.choices?.[0]?.message?.content || '';
  }
  response = await fetchImpl(seat.endpoint.replace('{model}', encodeURIComponent(model)), {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0 } })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error('gemini_http_' + response.status + '_' + (body.error?.status || '')), { code: 'PROVIDER_HTTP_ERROR' });
  return body.candidates?.[0]?.content?.parts?.map(part => part.text).join('') || '';
}

function aggregateNineVotes(firstPassVotes, crossVotes) {
  const required = new Set(SEATS.map(seat => seat.seat_id));
  if (!Array.isArray(firstPassVotes) || !Array.isArray(crossVotes) ||
      firstPassVotes.length !== 9 || crossVotes.length !== 9) return 0;

  const firstBySeat = new Map(firstPassVotes.map(v => [v.seat_id, v]));
  const crossBySeat = new Map(crossVotes.map(v => [v.seat_id, v]));
  if (firstBySeat.size !== 9 || crossBySeat.size !== 9) return 0;
  for (const id of required) {
    if (!firstBySeat.has(id) || !crossBySeat.has(id)) return 0;
    if (![1, 0, -1].includes(firstBySeat.get(id).vote) || ![1, 0, -1].includes(crossBySeat.get(id).vote)) return 0;
  }

  // Nonlinear veto: any adversary/hardener rejection vetoes acceptance.
  for (const seat of SEATS.filter(s => s.role === 'adversary')) {
    if (firstBySeat.get(seat.seat_id).vote === -1 || crossBySeat.get(seat.seat_id).vote === -1) return -1;
  }
  // A cross-engine counterexample is a reject; it cannot be averaged away.
  if (crossVotes.some(v => v.vote === -1)) return -1;

  // A paired builder+verifier rejection within one engine is a confirmed engine-level failure.
  for (const engine of ENGINE_CONFIGS) {
    const builder = firstBySeat.get(engine.id + '-builder').vote;
    const verifier = firstBySeat.get(engine.id + '-verifier').vote;
    if (builder === -1 && verifier === -1) return -1;
  }

  // Uncertainty amplifies to ABSTAIN. Acceptance requires all nine blind votes
  // AND all nine cross-verification votes to be +1 across all three engines.
  if (firstPassVotes.some(v => v.vote !== 1) || crossVotes.some(v => v.vote !== 1)) return 0;
  const engineCoverage = new Set(firstPassVotes.map(v => v.engine));
  return engineCoverage.size === 3 ? 1 : 0;
}

async function mapLimit(items, limit, worker, signal) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(items.length, Math.max(1, limit)) }, async () => {
    while (true) {
      if (signal && signal.aborted) return;
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(workers);
  return results.map((value, index) => value || {
    seat_id: items[index].seat_id, engine: items[index].engine, role: items[index].role,
    channel_id: items[index].channel_id, vote: 0, claim: '', evidence: 'cancelled_before_dispatch',
    error_code: 'CANCELLED', status: 'pending', latency_ms: 0
  });
}

function providerStatus(engine, env, injected) {
  if (injected) return 'simulated';
  if (engine.id === 'muse') return env.MUSE_API_KEY ? 'pending-connector' : 'pending-provisioning';
  if (!env[engine.envKey]) return 'pending-provisioning';
  return 'credential-present-live-calls-disabled-no-spend';
}

async function runTernary(opts = {}) {
  const env = opts.env || process.env;
  const injectedTransport = typeof opts.transport === 'function';
  const mockedFetch = typeof opts.fetchImpl === 'function';
  const transport = opts.transport || defaultTransport;
  const timeoutMs = Math.max(1000, Math.min(MAX_TIMEOUT_MS, Number(opts.timeoutMs) || DEFAULT_TIMEOUT_MS));
  const concurrency = Math.max(1, Math.min(MAX_CONCURRENCY, Number(opts.concurrency) || MAX_CONCURRENCY));
  const task = String(opts.task || '');
  const target = opts.target || null;
  const runStarted = new Date().toISOString();
  const runStartedMs = Date.now();
  const runLedger = [];
  let ledgerHead = ZERO_HASH;

  let taskHash;
  let inputHash;
  let seed;
  let runId;
  try {
    if (!task.trim() || task.length > 4000) throw Object.assign(new Error('task_must_contain_1_to_4000_characters'), { code: 'INVALID_INPUT' });
    if (opts.seed !== undefined && (typeof opts.seed !== 'string' || !opts.seed.length || opts.seed.length > 128)) {
      throw Object.assign(new Error('seed_must_contain_1_to_128_characters'), { code: 'INVALID_INPUT' });
    }
    taskHash = sha256(task);
    inputHash = sha256(canonical({ schema: 'heavenzfire.task-envelope.v1', task_hash: taskHash, target }));
    seed = opts.seed || sha256(PROMPT_VERSION + '|' + inputHash).slice(0, 32);
    runId = sha256('heavenzfire.ternary.run.v1|' + inputHash + '|' + seed).slice(0, 24);
  } catch (error) {
    return { schema: 'heavenzfire.ternary-result.v2', ok: false, ternary: 0, effective_ternary: 0,
      gate_action: 'abstain', error_code: error.code || 'INVALID_INPUT', error: String(error.message || error),
      seats: [], cross_verification: [], run_ledger: [] };
  }

  async function record(type, data) {
    const entry = { schema: 'heavenzfire.ternary-ledger-entry.v1', sequence: runLedger.length + 1,
      timestamp: new Date().toISOString(), run_id: runId, input_hash: inputHash, seed, type, ...data, previous_hash: ledgerHead };
    entry.hash = sha256(canonical(entry));
    ledgerHead = entry.hash;
    runLedger.push(entry);
    if (typeof opts.appendLedger === 'function') {
      try { await opts.appendLedger('ternary.' + type, entry); }
      catch (error) { throw Object.assign(new Error('persistent_ledger_append_failed'), { code: 'LEDGER_APPEND_FAILED', cause: error }); }
    }
    return entry;
  }

  const phases = { validate: runStarted, authorize_started: null, authorize_finished: null,
    blind_first_pass_started: null, blind_first_pass_finished: null, first_pass_committed: null,
    cross_verify_started: null, cross_verify_finished: null, aggregate_finished: null, ledger_finished: null };
  try {
    await record('run.started', { phase: 'validate', task_hash: taskHash, target_hash: target ? sha256(String(target)) : null,
      prompt_version: PROMPT_VERSION, seat_count: 9, concurrency, timeout_ms: timeoutMs });

    phases.authorize_started = new Date().toISOString();
    if (target) {
      const scope = opts.scope;
      const gate = verifyScope(scope, target, null);
      phases.authorize_finished = new Date().toISOString();
      if (!gate.ok) {
        await record('scope.denied', { phase: 'authorize', reason: gate.reason, gate_action: 'deny' });
        return { schema: 'heavenzfire.ternary-result.v2', ok: false, run_id: runId, input_hash: inputHash, seed,
          ternary: -1, effective_ternary: -1, gate_action: 'deny', error_code: 'SCOPE_DENIED',
          reason: gate.reason, seats: [], cross_verification: [], phases, run_ledger: runLedger, ledger_head: ledgerHead };
      }
    } else phases.authorize_finished = new Date().toISOString();
    await record('scope.authorized', { phase: 'authorize', gate_action: 'continue', target_hash: target ? sha256(String(target)) : null });

    phases.blind_first_pass_started = new Date().toISOString();
    const firstPass = await mapLimit(SEATS, concurrency, async seat => {
      const startedAt = new Date().toISOString();
      const startedMs = Date.now();
      const key = env[seat.envKey] || null;
      const model = env[seat.modelEnv] || seat.defaultModel;
      const seatSeed = sha256(seed + '|' + seat.seat_id).slice(0, 32);
      let parsed;
      let status = injectedTransport || mockedFetch ? 'simulated' : providerStatus(ENGINE_CONFIGS.find(e => e.id === seat.engine), env, false);
      if (opts.signal && opts.signal.aborted) {
        parsed = { vote: 0, claim: '', evidence: 'cancelled_before_call', error_code: 'CANCELLED' };
      } else if (!injectedTransport && !opts.allowProviderCalls) {
        parsed = { vote: 0, claim: '', evidence: 'live_provider_calls_disabled_no_spend', error_code: 'PROVIDER_CALLS_DISABLED' };
      } else if (!injectedTransport && !key) {
        parsed = { vote: 0, claim: '', evidence: 'credential_not_configured', error_code: 'MISSING_CREDENTIAL' };
      } else {
        const prompt = canonicalPrompt(task, seat, seatSeed);
        let timer;
        try {
          const response = await Promise.race([
            Promise.resolve(transport(seat, model, prompt, key, { phase: 'blind_first_pass', timeoutMs, signal: opts.signal, runId, seed: seatSeed, fetchImpl: opts.fetchImpl })),
            new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('seat_timeout'), { code: 'TIMEOUT' })), timeoutMs); })
          ]);
          parsed = parseVote(response);
          if (parsed.error_code) status = 'simulated-invalid';
          else if (!injectedTransport && !mockedFetch) status = 'live';
        } catch (error) {
          parsed = { vote: 0, claim: '', evidence: String(error.message || error).slice(0, 300),
            error_code: error.code || (error.name === 'AbortError' ? 'CANCELLED' : 'TRANSPORT_ERROR') };
          status = injectedTransport || mockedFetch ? 'simulated-error' : 'failed';
        } finally { if (timer) clearTimeout(timer); }
      }
      const result = { seat_id: seat.seat_id, engine: seat.engine, role: seat.role, channel_id: seat.channel_id,
        model, phase: 'blind_first_pass', vote: parsed.vote, claim: parsed.claim || '', evidence: parsed.evidence || '',
        evidence_hash: sha256((parsed.claim || '') + '|' + (parsed.evidence || '')),
        output_hash: sha256(canonical({ vote: parsed.vote, claim: parsed.claim || '', evidence: parsed.evidence || '' })),
        input_hash: sha256(canonical({ input_hash: inputHash, seat_id: seat.seat_id, seed: seatSeed, phase: 'blind_first_pass' })),
        seed: seatSeed, started_at: startedAt, finished_at: new Date().toISOString(), latency_ms: Date.now() - startedMs,
        status, error_code: parsed.error_code || null, verification_route: 'independent-seat-first-pass' };
      await record('seat.first_pass', { phase: 'blind_first_pass', seat_id: seat.seat_id, engine: seat.engine, role: seat.role,
        channel_id: seat.channel_id, input_hash: result.input_hash, output_hash: result.output_hash, seed: seatSeed,
        vote: result.vote, status: result.status, error_code: result.error_code, latency_ms: result.latency_ms,
        started_at: result.started_at, finished_at: result.finished_at, verification_route: result.verification_route });
      return result;
    }, opts.signal);
    phases.blind_first_pass_finished = new Date().toISOString();
    phases.first_pass_committed = phases.blind_first_pass_finished;
    await record('first_pass.committed', { phase: 'commit_blind_votes', votes: firstPass.map(v => ({
      seat_id: v.seat_id, engine: v.engine, role: v.role, vote: v.vote, output_hash: v.output_hash, status: v.status
    })) });

    phases.cross_verify_started = new Date().toISOString();
    const crossVerification = await mapLimit(SEATS, concurrency, async seat => {
      const startedAt = new Date().toISOString();
      const startedMs = Date.now();
      const key = env[seat.envKey] || null;
      const model = env[seat.modelEnv] || seat.defaultModel;
      const seatSeed = sha256(seed + '|cross|' + seat.seat_id).slice(0, 32);
      const peers = firstPass.filter(item => item.engine !== seat.engine && item.role === seat.role)
        .map(item => ({ engine: item.engine, seat_id: item.seat_id, vote: item.vote, claim: item.claim,
          evidence_hash: item.evidence_hash, output_hash: item.output_hash }));
      let parsed;
      let status = injectedTransport || mockedFetch ? 'simulated' : providerStatus(ENGINE_CONFIGS.find(e => e.id === seat.engine), env, false);
      if (opts.signal && opts.signal.aborted) {
        parsed = { vote: 0, claim: '', evidence: 'cancelled_before_cross_verification', error_code: 'CANCELLED' };
      } else if (!injectedTransport && !opts.allowProviderCalls) {
        parsed = { vote: 0, claim: '', evidence: 'live_provider_calls_disabled_no_spend', error_code: 'PROVIDER_CALLS_DISABLED' };
      } else if (!injectedTransport && !key) {
        parsed = { vote: 0, claim: '', evidence: 'credential_not_configured', error_code: 'MISSING_CREDENTIAL' };
      } else {
        let timer;
        try {
          const prompt = crossVerificationPrompt(task, seat, peers, seatSeed);
          const response = await Promise.race([
            Promise.resolve(transport(seat, model, prompt, key, { phase: 'cross_verify', timeoutMs, signal: opts.signal, runId, seed: seatSeed, peers, fetchImpl: opts.fetchImpl })),
            new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('seat_timeout'), { code: 'TIMEOUT' })), timeoutMs); })
          ]);
          parsed = parseVote(response);
          if (parsed.error_code) status = 'simulated-invalid';
          else if (!injectedTransport && !mockedFetch) status = 'live';
        } catch (error) {
          parsed = { vote: 0, claim: '', evidence: String(error.message || error).slice(0, 300),
            error_code: error.code || (error.name === 'AbortError' ? 'CANCELLED' : 'TRANSPORT_ERROR') };
          status = injectedTransport || mockedFetch ? 'simulated-error' : 'failed';
        } finally { if (timer) clearTimeout(timer); }
      }
      const reviewedHashes = peers.map(p => p.output_hash).sort();
      const result = { seat_id: seat.seat_id, engine: seat.engine, role: seat.role, channel_id: seat.channel_id,
        model, phase: 'cross_verify', reviewed_engine_ids: peers.map(p => p.engine).sort(), reviewed_output_hashes: reviewedHashes,
        vote: parsed.vote, claim: parsed.claim || '', evidence: parsed.evidence || '',
        output_hash: sha256(canonical({ vote: parsed.vote, claim: parsed.claim || '', evidence: parsed.evidence || '' })),
        input_hash: sha256(canonical({ input_hash: inputHash, seat_id: seat.seat_id, seed: seatSeed, phase: 'cross_verify', reviewed_hashes: reviewedHashes })),
        seed: seatSeed, started_at: startedAt, finished_at: new Date().toISOString(), latency_ms: Date.now() - startedMs,
        status, error_code: parsed.error_code || null, verification_route: 'two-peer-engine-cross-verification' };
      await record('seat.cross_verification', { phase: 'cross_verify', seat_id: seat.seat_id, engine: seat.engine, role: seat.role,
        channel_id: seat.channel_id, input_hash: result.input_hash, output_hash: result.output_hash, reviewed_output_hashes: reviewedHashes,
        seed: seatSeed, vote: result.vote, status: result.status, error_code: result.error_code, latency_ms: result.latency_ms,
        started_at: result.started_at, finished_at: result.finished_at, verification_route: result.verification_route });
      return result;
    }, opts.signal);
    phases.cross_verify_finished = new Date().toISOString();

    const ternary = aggregateNineVotes(firstPass, crossVerification);
    phases.aggregate_finished = new Date().toISOString();
    const ownerOverride = opts.ownerOverride && [-1, 0, 1].includes(opts.ownerOverride.ternary) &&
      typeof opts.ownerOverride.reason === 'string' && opts.ownerOverride.reason.trim()
      ? { applied: true, ternary: opts.ownerOverride.ternary, reason: opts.ownerOverride.reason.trim().slice(0, 300) }
      : { applied: false, ternary: null, reason: null };
    const effectiveTernary = ownerOverride.applied ? ownerOverride.ternary : ternary;
    const gateAction = ownerOverride.applied ? 'owner_override' : effectiveTernary === 1 ? 'allow' : effectiveTernary === -1 ? 'deny' : 'abstain';

    const seatOccupancy = Object.fromEntries(ENGINE_CONFIGS.map(engine => {
      const seats = SEATS.filter(seat => seat.engine === engine.id);
      const status = injectedTransport ? 'simulated' : providerStatus(engine, env, false);
      return [engine.id, { status, seat_ids: seats.map(seat => seat.seat_id), credential_present: Boolean(env[engine.envKey]) }];
    }));
    const pipelineHealth = SEATS.map(seat => {
      const first = firstPass.find(v => v.seat_id === seat.seat_id);
      const cross = crossVerification.find(v => v.seat_id === seat.seat_id);
      return { pipeline_id: seat.channel_id, seat_id: seat.seat_id, engine: seat.engine, role: seat.role,
        status: first.status === 'simulated' && cross.status === 'simulated' ? 'simulated' :
          first.status === 'live' && cross.status === 'live' ? 'live' : 'pending',
        latency_ms: (first.latency_ms || 0) + (cross.latency_ms || 0),
        error_count: Number(Boolean(first.error_code)) + Number(Boolean(cross.error_code)),
        error_codes: [first.error_code, cross.error_code].filter(Boolean) };
    });

    await record('aggregate.completed', { phase: 'aggregate', ternary, effective_ternary: effectiveTernary,
      gate_action: gateAction, owner_override: ownerOverride, first_pass_votes: firstPass.map(v => ({
        seat_id: v.seat_id, engine: v.engine, role: v.role, vote: v.vote, output_hash: v.output_hash
      })), cross_verification_votes: crossVerification.map(v => ({
        seat_id: v.seat_id, engine: v.engine, role: v.role, vote: v.vote, output_hash: v.output_hash,
        reviewed_output_hashes: v.reviewed_output_hashes
      })) });
    phases.ledger_finished = new Date().toISOString();

    return { schema: 'heavenzfire.ternary-result.v2', ok: effectiveTernary === 1, run_id: runId,
      input_hash: inputHash, task_hash: taskHash, seed, prompt_version: PROMPT_VERSION,
      ternary, effective_ternary: effectiveTernary, gate_action: gateAction, owner_override: ownerOverride,
      quorum: { required: 9, received: firstPass.length, cross_verified: crossVerification.length, met: firstPass.length === 9 && crossVerification.length === 9 },
      seats: firstPass, cross_verification: crossVerification, seat_occupancy: seatOccupancy,
      pipeline_health: pipelineHealth, phases, run_ledger: runLedger, ledger_head: ledgerHead,
      duration_ms: Date.now() - runStartedMs, external_provider_calls: opts.allowProviderCalls === true && !injectedTransport && !mockedFetch };
  } catch (error) {
    return { schema: 'heavenzfire.ternary-result.v2', ok: false, run_id: runId, input_hash: inputHash, seed,
      ternary: 0, effective_ternary: 0, gate_action: 'abstain', error_code: error.code || 'INTERNAL_ERROR',
      error: String(error.message || error).slice(0, 300), phases, run_ledger: runLedger, ledger_head: ledgerHead,
      duration_ms: Date.now() - runStartedMs };
  }
}

module.exports = { SEATS, ENGINE_CONFIGS, ROLE_CONFIGS, PROMPT_VERSION, canonicalPrompt,
  crossVerificationPrompt, parseVote, aggregateNineVotes, runTernary, MAX_CONCURRENCY };
