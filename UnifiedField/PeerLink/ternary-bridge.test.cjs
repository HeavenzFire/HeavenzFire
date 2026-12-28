'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const b = require('./ternary-bridge.cjs');
const env = { OPENAI_API_KEY: 'test-gpt', GEMINI_API_KEY: 'test-gem', ANTHROPIC_API_KEY: 'test-cla' };

test('blind ternary consensus +1 when all three confirm, keys never in ledger', async () => {
  const seen = [];
  const transport = async (seat, model, prompt, key) => {
    seen.push({ seat: seat.id, key });
    return JSON.stringify({ vote: 1, claim: 'true', evidence: 'checked' });
  };
  const r = await b.runTernary({ task: 'is 2+2=4', env, transport });
  assert.equal(r.ternary, 1);
  assert.equal(r.seats.length, 3);
  assert.deepEqual(seen.map(s => s.seat).sort(), ['Muse', 'gemini', 'gpt']);
  assert.equal(seen.find(s => s.seat === 'gpt').key, 'test-gpt');
  assert.equal(seen.find(s => s.seat === 'gemini').key, 'test-gem');
  assert.ok(!JSON.stringify(r).includes('test-gpt'));
  assert.match(r.hash, /^[a-f0-9]{64}$/);
  assert.match(r.prompt_hash, /^[a-f0-9]{64}$/);
});

test('any -1 rejects, any 0 unknown, missing key is 0 not fake', async () => {
  const reject = await b.runTernary({ task: 'x', env, transport: async seat =>
    JSON.stringify({ vote: seat.id === 'gemini' ? -1 : 1, claim: '', evidence: '' }) });
  assert.equal(reject.ternary, -1);
  const unknown = await b.runTernary({ task: 'x', env: { OPENAI_API_KEY: 'k' },
    transport: async () => JSON.stringify({ vote: 1, claim: '', evidence: '' }) });
  assert.equal(unknown.ternary, 0);
  assert.ok(unknown.seats.some(s => /key_not_configured/.test(s.reason || '')));
  const garbage = await b.runTernary({ task: 'x', env, transport: async () => 'no json here' });
  assert.equal(garbage.ternary, 0);
});

test('out-of-scope target refused before any seat is called', async () => {
  let called = false;
  const r = await b.runTernary({ task: 'scan it', target: 'evil.test', env,
    transport: async () => { called = true; return '{}'; } });
  assert.equal(r.ternary, -1);
  assert.equal(called, false);
});
