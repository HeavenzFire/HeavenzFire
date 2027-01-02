'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SeatRunner, measure, clampSeats, MAX_SEATS } = require('./seat-runner.cjs');

const okTransport = async () => JSON.stringify({ vote: 1, claim: 'true', evidence: 'checked' });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'seats-'));

test('clamp: up to 48, never more, never zero', () => {
  assert.equal(MAX_SEATS, 48);
  assert.equal(clampSeats(48), 48);
  assert.equal(clampSeats(1000), 48);
  assert.equal(clampSeats(0), 1);
});

test('48 seats spin: 16 tasks x3 = 48 acked jobs, 16 artifacts, ternary +1', async () => {
  const dir = tmp();
  const m = await measure({ seats: 48, tasks: 16,
    env: { OPENAI_API_KEY: 'test-key' }, transport: okTransport,
    statePath: path.join(dir, 'state.json'), artifactDir: path.join(dir, 'art') });
  assert.equal(m.seats, 48);
  assert.equal(m.acked, 48);
  assert.equal(m.completedJobs, 48);
  assert.equal(m.artifacts, 16);
  assert.equal(m.ternary['+1'], 16);
  assert.ok(m.wallMs >= 0 && m.jobsPerSec > 0);
  assert.equal(fs.readdirSync(path.join(dir, 'art')).length, 16);
  assert.match(m.console, /gpt-48:idle/);
  assert.ok(!JSON.stringify(m).includes('test-key'), 'key never in report');
});

test('existing fabric: loopback base needs no provider key, seats run', async () => {
  const r = new SeatRunner({ seats: 48, env: {}, transport: okTransport });
  assert.equal(r.base, 'http://127.0.0.1:11820/v1');
  assert.equal(r.model, 'heavenzfire-unified');
  r.enqueue({ id: 'fab', prompt: 'is 2+2=4' });
  const rep = await r.run();
  assert.equal(rep.ternary['+1'], 1);
  assert.equal(rep.backend, 'heavenzfire-fabric-local');
  assert.equal(rep.keyConfigured, false);
  assert.match(r.renderConsole(), /not-required\(loopback fabric\)/);
});

test('missing key on non-loopback base: honest 0, no fake completion', async () => {
  const r = new SeatRunner({ seats: 48, env: { HEAVENZFIRE_AI_BASE_URL: 'https://api.openai.com/v1' }, transport: okTransport });
  r.enqueue({ id: 't1', prompt: 'is 2+2=4' });
  const rep = await r.run();
  assert.equal(rep.ternary['0'], 1);
  assert.equal(rep.keyConfigured, false);
  assert.equal(rep.running, 0);
  assert.ok(r.ledger.some(e => e.type === 'job_done' && /key_not_configured/.test(e.reason)));
});

test('any -1 rejects; duplicate enqueue ignored; scope gate refuses target', async () => {
  const r = new SeatRunner({ seats: 4, env: { OPENAI_API_KEY: 'k' },
    transport: async seat => JSON.stringify({ vote: seat.id === 'gpt-01' ? -1 : 1, claim: '', evidence: '' }) });
  r.enqueue({ id: 'a', prompt: 'x' });
  assert.equal(r.enqueue({ id: 'a', prompt: 'x' }).duplicate, true);
  const bad = r.enqueue({ id: 'b', prompt: 'scan', target: 'evil.test' });
  assert.ok(bad.rejected);
  const rep = await r.run();
  assert.equal(rep.ternary['-1'], 2); // seat reject + scope reject
});

test('checkpoint/resume: completed never re-run, missing slots re-queued', async () => {
  const dir = tmp();
  const statePath = path.join(dir, 'state.json');
  const r1 = new SeatRunner({ seats: 2, env: { OPENAI_API_KEY: 'k' }, transport: okTransport, statePath });
  r1.enqueue({ id: 'done-task', prompt: 'p1' });
  await r1.run();
  r1.enqueue({ id: 'pending-task', prompt: 'p2' });   // checkpointed, not run (crash point)
  let calls = 0;
  const r2 = SeatRunner.resume({ seats: 2, env: { OPENAI_API_KEY: 'k' }, statePath,
    transport: async () => { calls++; return JSON.stringify({ vote: 1, claim: '', evidence: '' }); } });
  const rep = await r2.run();
  assert.equal(calls, 3, 'only pending task slots ran');
  assert.equal(rep.artifacts, 2);
  assert.equal(rep.ternary['+1'], 2);
  assert.ok(r2.ledger.some(e => e.type === 'resume'));
});

test('ledger is hash-chained and console shows every seat', async () => {
  const r = new SeatRunner({ seats: 48, env: { OPENAI_API_KEY: 'k' }, transport: okTransport });
  r.enqueue({ id: 'x', prompt: 'p' });
  await r.run();
  for (let i = 1; i < r.ledger.length; i++)
    assert.equal(r.ledger[i].prev, r.ledger[i - 1].hash);
  const view = r.renderConsole();
  for (const id of ['gpt-01', 'gpt-24', 'gpt-48']) assert.ok(view.includes(id));
});
