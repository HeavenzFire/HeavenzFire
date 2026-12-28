'use strict';
// Ternary Muse+GPT+Gemini bridge. Each seat reads ONLY its own key from env
// (host secret store), never sees another seat's key, keys never enter the
// ledger. Blind first pass on identical canonical prompt, temperature 0,
// structured ternary vote, cross-verify, consensus: any -1 reject, any 0
// unknown (gather evidence, never guess), else +1. Hash-chained ledger.
// Own/authorized sites only: scope gate from tool-adapters applies to any
// target named in the task. Live smoke requires Zachary's keys in env;
// tests use injected mock transports, zero spend.
const crypto = require('node:crypto');
const { consensus, verifyScope } = require('./tool-adapters.cjs');

const SEATS = [
  { id: 'gpt', envKey: 'OPENAI_API_KEY', modelEnv: 'OPENAI_MODEL', defaultModel: 'gpt-4.1-mini',
    endpoint: 'https://api.openai.com/v1/chat/completions' },
  { id: 'gemini', envKey: 'GEMINI_API_KEY', modelEnv: 'GEMINI_MODEL', defaultModel: 'gemini-2.5-flash',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent' },
  { id: 'Muse', envKey: 'ANTHROPIC_API_KEY', modelEnv: 'ANTHROPIC_MODEL', defaultModel: 'claude-sonnet-4-5',
    endpoint: 'https://api.anthropic.com/v1/messages' },
];
const PROMPT_VERSION = 'ternary-v1';
function canonicalPrompt(task) {
  return ['You are one seat in a ternary consensus. Answer ONLY JSON:',
    '{"vote":1|0|-1,"claim":"short","evidence":"short"}',
    'vote 1=confirmed true, 0=insufficient evidence, -1=confirmed false/reject.',
    'Never guess: use 0 when evidence is insufficient.', 'TASK:', String(task)].join('\n');
}
function parseVote(text) {
  try {
    const m = String(text).match(/\{[\s\S]*\}/);
    const obj = JSON.parse(m[0]);
    if (![1, 0, -1].includes(obj.vote)) return { vote: 0, claim: '', evidence: 'unparseable_vote' };
    return { vote: obj.vote, claim: String(obj.claim || '').slice(0, 500), evidence: String(obj.evidence || '').slice(0, 500) };
  } catch { return { vote: 0, claim: '', evidence: 'unparseable_response' }; }
}
async function defaultTransport(seat, model, prompt, key) {
  let res;
  if (seat.id === 'gpt') {
    res = await fetch(seat.endpoint, { method: 'POST', signal: AbortSignal.timeout(60000),
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model, temperature: 0, messages: [{ role: 'user', content: prompt }] }) });
    const j = await res.json();
    if (!res.ok) throw new Error('gpt_http_' + res.status);
    return j.choices?.[0]?.message?.content || '';
  }
  if (seat.id === 'gemini') {
    res = await fetch(seat.endpoint.replace('{model}', encodeURIComponent(model)), { method: 'POST',
      signal: AbortSignal.timeout(60000),
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0 } }) });
    const j = await res.json();
    if (!res.ok) throw new Error('gemini_http_' + res.status + '_' + (j.error?.status || ''));
    return j.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
  }
  res = await fetch(seat.endpoint, { method: 'POST', signal: AbortSignal.timeout(60000),
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model, max_tokens: 512, temperature: 0, messages: [{ role: 'user', content: prompt }] }) });
  const j = await res.json();
  if (!res.ok) throw new Error('claude_http_' + res.status);
  return (j.content || []).map(c => c.text || '').join('');
}

let ledgerHead = '0'.repeat(64);
function ledger(record) {
  const entry = { ts: new Date().toISOString(), prev: ledgerHead, prompt_version: PROMPT_VERSION, ...record };
  entry.hash = crypto.createHash('sha256').update(JSON.stringify(entry)).digest('hex');
  ledgerHead = entry.hash;
  return entry;
}

// opts: { task, target?, scope?, env=process.env, transport=defaultTransport }
async function runTernary(opts = {}) {
  if (opts.target) {
    const gate = verifyScope(opts.scope, opts.target, null);
    if (!gate.ok) return ledger({ ternary: -1, ok: false, reason: gate.reason, seats: [] });
  }
  const env = opts.env || process.env;
  const transport = opts.transport || defaultTransport;
  const prompt = canonicalPrompt(opts.task || '');
  const promptHash = crypto.createHash('sha256').update(prompt).digest('hex');
  const seats = await Promise.all(SEATS.map(async seat => {
    const key = env[seat.envKey];
    const model = env[seat.modelEnv] || seat.defaultModel;
    if (!key) return { seat: seat.id, model, vote: 0, reason: 'key_not_configured_' + seat.envKey };
    try {
      const text = await transport(seat, model, prompt, key);
      return { seat: seat.id, model, ...parseVote(text) };
    } catch (e) {
      return { seat: seat.id, model, vote: 0, reason: String(e.message || e).slice(0, 160) };
    }
  }));
  const votes = seats.map(s => s.vote);
  const ternary = consensus(votes);
  return ledger({ ternary, ok: ternary === 1, prompt_hash: promptHash,
    task: String(opts.task || '').slice(0, 500), seats,
    reason: ternary === 1 ? 'consensus_confirmed' : ternary === -1 ? 'seat_rejected' : 'insufficient_evidence_gather_more' });
}
module.exports = { SEATS, PROMPT_VERSION, canonicalPrompt, parseVote, runTernary };
