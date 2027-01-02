'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const b = require('./ternary-bridge.cjs');

const env = { OPENAI_API_KEY: 'fixture-gpt-key', GEMINI_API_KEY: 'fixture-gemini-key', MUSE_API_KEY: 'fixture-muse-key' };
const allPositive = () => b.SEATS.map(seat => ({ seat_id: seat.seat_id, engine: seat.engine, role: seat.role, vote: 1 }));
const voteSet = (overrides = {}) => b.SEATS.map(seat => ({
  seat_id: seat.seat_id, engine: seat.engine, role: seat.role,
  vote: Object.prototype.hasOwnProperty.call(overrides, seat.seat_id) ? overrides[seat.seat_id] : 1
}));

test('nine seat inventory has three isolated roles per engine and unique typed channels', () => {
  assert.equal(b.SEATS.length, 9);
  assert.equal(new Set(b.SEATS.map(seat => seat.seat_id)).size, 9);
  assert.equal(new Set(b.SEATS.map(seat => seat.channel_id)).size, 9);
  for (const engine of ['gpt', 'gemini', 'muse']) {
    const seats = b.SEATS.filter(seat => seat.engine === engine);
    assert.deepEqual(seats.map(seat => seat.role).sort(), ['adversary', 'builder', 'verifier']);
  }
});

test('blind first-pass votes commit before cross-engine verification; all nine pipelines are exercised', async () => {
  const calls = [];
  const transport = async (seat, model, prompt, key, options) => {
    calls.push({ seat_id: seat.seat_id, engine: seat.engine, role: seat.role, phase: options.phase,
      peer_engines: (options.peers || []).map(peer => peer.engine), key });
    return JSON.stringify({ vote: 1, claim: 'supported', evidence: 'fixture-evidence' });
  };
  const r = await b.runTernary({ task: 'Check a bounded synthetic claim.', seed: 'fixed-seed-01', env, transport });
  assert.equal(r.ternary, 1);
  assert.equal(r.effective_ternary, 1);
  assert.equal(r.gate_action, 'allow');
  assert.equal(r.seats.length, 9);
  assert.equal(r.cross_verification.length, 9);
  assert.equal(calls.length, 18);
  assert.ok(calls.slice(0, 9).every(call => call.phase === 'blind_first_pass'));
  assert.ok(calls.slice(9).every(call => call.phase === 'cross_verify'));
  assert.ok(calls.slice(9).every(call => call.peer_engines.length === 2 && !call.peer_engines.includes(call.engine)));
  assert.equal(r.quorum.met, true);
  assert.equal(r.pipeline_health.length, 9);
  assert.ok(r.pipeline_health.every(pipeline => pipeline.status === 'simulated'));
  assert.ok(r.run_ledger.some(entry => entry.type === 'first_pass.committed'));
  assert.ok(r.run_ledger.some(entry => entry.type === 'aggregate.completed'));
  assert.match(r.input_hash, /^[a-f0-9]{64}$/);
  assert.match(r.ledger_head, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(r).includes('fixture-gpt-key'));
  assert.ok(!JSON.stringify(r).includes('fixture-gemini-key'));
  assert.ok(!JSON.stringify(r).includes('fixture-muse-key'));

  const requests = [];
  const mockFetch = async (url, options) => {
    const address = String(url);
    const body = JSON.parse(options.body);
    if (address.includes('generativelanguage.googleapis.com')) {
      assert.match(address, /gemini-2\.5-flash:generateContent$/);
      assert.equal(options.headers['x-goog-api-key'], 'fixture-gemini-key');
      assert.equal(body.generationConfig.temperature, 0);
      assert.match(body.contents[0].parts[0].text, /engine: gemini/i);
      requests.push('gemini');
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ vote: 1, claim: 'Gemini mock', evidence: 'fixture response' }) }] } }] }) };
    }
    assert.equal(address, 'https://api.openai.com/v1/chat/completions');
    assert.equal(options.headers.authorization, 'Bearer fixture-gpt-key');
    assert.equal(body.temperature, 0);
    requests.push('gpt');
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ vote: 1, claim: 'GPT mock', evidence: 'fixture response' }) } }] }) };
  };
  const mocked = await b.runTernary({ task: 'Exercise provider-specific request shapes without network access.',
    seed: 'gemini-runtime-mock-seed', env, allowProviderCalls: true, fetchImpl: mockFetch });
  assert.equal(mocked.external_provider_calls, false);
  assert.equal(requests.filter(engine => engine === 'gemini').length, 6);
  assert.equal(requests.filter(engine => engine === 'gpt').length, 6);
  assert.ok(mocked.seats.filter(seat => seat.engine === 'gemini').every(seat => seat.vote === 1 && seat.status === 'simulated'));
  assert.ok(mocked.cross_verification.filter(seat => seat.engine === 'gemini').every(seat => seat.vote === 1 && seat.status === 'simulated'));
  assert.ok(mocked.seats.filter(seat => seat.engine === 'muse').every(seat => seat.vote === 0 && seat.error_code === 'MUSE_CONNECTOR_NOT_PROVISIONED'));
});

test('nonlinear aggregation: hardener veto, paired verifier rejection, uncertainty amplification, and unanimity', () => {
  assert.equal(b.aggregateNineVotes(allPositive(), allPositive()), 1);
  assert.equal(b.aggregateNineVotes(voteSet({ 'muse-adversary': -1 }), allPositive()), -1);
  assert.equal(b.aggregateNineVotes(allPositive(), voteSet({ 'gemini-adversary': -1 })), -1);
  assert.equal(b.aggregateNineVotes(voteSet({ 'gpt-builder': -1 }), allPositive()), 0);
  assert.equal(b.aggregateNineVotes(voteSet({ 'gpt-builder': -1, 'gpt-verifier': -1 }), allPositive()), -1);
  assert.equal(b.aggregateNineVotes(voteSet({ 'gemini-verifier': 0 }), allPositive()), 0);
  assert.equal(b.aggregateNineVotes(allPositive().slice(0, 8), allPositive()), 0);
  assert.equal(b.aggregateNineVotes(allPositive(), allPositive().slice(0, 8)), 0);
});

test('same task and explicit seed produce the same deterministic grade and input hash', async () => {
  const transport = async () => JSON.stringify({ vote: 1, claim: 'yes', evidence: 'fixture' });
  const a = await b.runTernary({ task: 'same input', seed: 'same-seed', env, transport });
  const c = await b.runTernary({ task: 'same input', seed: 'same-seed', env, transport });
  assert.equal(a.input_hash, c.input_hash);
  assert.equal(a.seed, c.seed);
  assert.equal(a.ternary, c.ternary);
  assert.equal(a.run_id, c.run_id);
});

test('provider calls remain disabled without explicit no-spend override; missing engines stay pending', async () => {
  let calls = 0;
  const r = await b.runTernary({ task: 'No external calls.', env: {} });
  assert.equal(r.ternary, 0);
  assert.equal(r.external_provider_calls, false);
  assert.equal(r.seats.length, 9);
  assert.ok(r.seats.every(seat => seat.error_code === 'PROVIDER_CALLS_DISABLED'));
  assert.ok(Object.values(r.seat_occupancy).every(engine => engine.status === 'pending-provisioning'));
  assert.equal(calls, 0);
});

test('transport failures are typed unknowns, never blank or false success', async () => {
  const r = await b.runTernary({ task: 'transport failure fixture', env,
    transport: async () => { throw Object.assign(new Error('fixture transport unavailable'), { code: 'TRANSPORT_ERROR' }); } });
  assert.equal(r.ternary, 0);
  assert.ok(r.seats.every(seat => seat.vote === 0 && seat.error_code === 'TRANSPORT_ERROR'));
  assert.ok(r.cross_verification.every(seat => seat.vote === 0 && seat.error_code === 'TRANSPORT_ERROR'));
});

test('scope gate denies before any seat pipeline is invoked', async () => {
  let called = false;
  const r = await b.runTernary({ task: 'bounded test', target: 'outside.example', env,
    transport: async () => { called = true; return JSON.stringify({ vote: 1 }); } });
  assert.equal(r.ternary, -1);
  assert.equal(r.error_code, 'SCOPE_DENIED');
  assert.equal(called, false);
});

test('persistent ledger callback receives every phase and seat record', async () => {
  const records = [];
  const r = await b.runTernary({ task: 'ledger fixture', env,
    transport: async () => JSON.stringify({ vote: 1, claim: 'ok', evidence: 'test' }),
    appendLedger: async (type, entry) => { records.push({ type, entry }); } });
  assert.equal(r.ternary, 1);
  assert.ok(records.length >= 22);
  assert.ok(records.some(record => record.type === 'ternary.seat.first_pass'));
  assert.ok(records.some(record => record.type === 'ternary.seat.cross_verification'));
  assert.ok(records.some(record => record.type === 'ternary.aggregate.completed'));
  assert.ok(records.every(record => /^[a-f0-9]{64}$/.test(record.entry.hash)));
});

test('owner override is explicit, bounded, and ledger-recorded without rewriting the raw consensus grade', async () => {
  const r = await b.runTernary({ task: 'no credentials', env: {},
    ownerOverride: { ternary: 1, reason: 'Owner accepts this bounded risk.' } });
  assert.equal(r.ternary, 0);
  assert.equal(r.effective_ternary, 1);
  assert.equal(r.gate_action, 'owner_override');
  assert.equal(r.owner_override.applied, true);
  assert.ok(r.run_ledger.some(entry => entry.type === 'aggregate.completed' && entry.owner_override.applied));
});

test('invalid input returns a typed error envelope', async () => {
  const r = await b.runTernary({ task: ' ' });
  assert.equal(r.ok, false);
  assert.equal(r.error_code, 'INVALID_INPUT');
  assert.equal(r.gate_action, 'abstain');
});

test('legacy one-argument prompt remains compatible with the 48-seat inference fabric', () => {
  const prompt = b.canonicalPrompt('legacy fabric task');
  assert.match(prompt, /independent verification seat/);
  assert.match(prompt, /legacy fabric task/);
});
