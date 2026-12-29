'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseVoteRepair, askBrain, Ledger, taskQueue, runCloud, localPoll,
  NINE_SEATS, nineMindsGate } = require('./rd-pipeline.cjs');

test('parseVoteRepair: clean, fenced, trailing comma, single quotes, bare keys, word, garbage', () => {
  assert.equal(parseVoteRepair('{"vote":1,"claim":"a","evidence":"b"}').vote, 1);
  assert.equal(parseVoteRepair('```json\n{"vote":-1,"claim":"a","evidence":"b"}\n```').vote, -1);
  assert.equal(parseVoteRepair('{"vote":1,"claim":"a",}').vote, 1);
  assert.equal(parseVoteRepair("{'vote':0,'claim':'a'}").vote, 0);
  assert.equal(parseVoteRepair('{vote:1,claim:"a"}').vote, 1);
  assert.equal(parseVoteRepair('vote: -1 because false').vote, -1);
  const g = parseVoteRepair('the model rambled with no answer');
  assert.equal(g.vote, 0); assert.equal(g.reason, 'unparseable_response');
});
test('askBrain repairs once, counts inferences, honest 0 after repair fails', async () => {
  let n = 0;
  const ok = await askBrain(async () => (++n === 1 ? 'rambling' : '{"vote":1,"claim":"c","evidence":"e"}'), 'Verify: 1=1');
  assert.equal(ok.vote, 1); assert.equal(ok.inferences, 2);
  const bad = await askBrain(async () => 'still rambling', 'Verify: x');
  assert.equal(bad.vote, 0); assert.equal(bad.reason, 'unparseable_after_repair'); assert.equal(bad.inferences, 2);
});
test('ledger hash chain verifies and tamper fails', () => {
  const l = new Ledger(); l.add('a', { x: 1 }); l.add('b', { y: 2 });
  assert.equal(Ledger.verify(l.entries).ok, true);
  const tampered = JSON.parse(JSON.stringify(l.entries)); tampered[0].x = 99;
  assert.equal(Ledger.verify(tampered).ok, false);
});
test('queue is aligned R&D, deterministic per cycle', () => {
  assert.deepEqual(taskQueue(7).map(t => t.id), taskQueue(7).map(t => t.id));
  assert.equal(taskQueue(7).length, 5);
});
test('cloud run: brain votes, checkpoint resume skips, dispatch+status written, ack round-trip', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-'));
  const transport = async () => '{"vote":1,"claim":"ok","evidence":"mock brain"}';
  const s1 = await runCloud({ root: dir, outDir: dir, cycle: 42, transport, env: {} });
  assert.equal(s1.counts.tasks, 5);
  assert.equal(s1.counts.inferences, 18); // 2 ternary tasks x 9 archangel seats
  assert.equal(s1.ledger_verified, true);
  assert.ok(fs.existsSync(path.join(dir, 'status.html')));
  assert.ok(fs.existsSync(path.join(dir, 'dispatch.json')));
  const s2 = await runCloud({ root: dir, outDir: dir, cycle: 42, transport, env: {} });
  assert.equal(s2.counts.skipped_checkpoint, 5); // resume: completed never re-run
  const ack = await localPoll({ statusFile: path.join(dir, 'status.json'), outDir: dir });
  assert.equal(ack.ledger_verified, true);
  assert.equal(ack.ack_of, s2.hash); // status.json holds latest run
  const s3 = await runCloud({ root: dir, outDir: dir, cycle: 43, transport, env: {} });
  assert.equal(s3.ack_ingested.verified, true); // local -> cloud direction ingested
});
test('no brain reachable => honest 0, never fake +1', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-'));
  const s = await runCloud({ root: dir, outDir: dir, cycle: 9,
    transport: async () => { throw new Error('brain_http_503'); }, env: {} });
  const ternary = s.results.filter(r => r.kind === 'ternary');
  assert.ok(ternary.every(r => r.ternary === 0));
});
test('nine archangel seats: named roles, quorum, drift, strict mode', async () => {
  assert.equal(NINE_SEATS.length, 9);
  assert.equal(NINE_SEATS[0].id, 'michael');
  assert.deepEqual([...new Set(NINE_SEATS.map(s => s.family))], ['Muse', 'gpt', 'gemini']);
  const allYes = await nineMindsGate(async () => '{"vote":1,"claim":"c","evidence":"e"}', 'Verify: 1=1');
  assert.equal(allYes.ternary, 1); assert.equal(allYes.drift, 0); assert.equal(allYes.inferences, 9);
  let n = 0;
  const split = await nineMindsGate(async () => (++n <= 3
    ? '{"vote":-1,"claim":"c","evidence":"e"}' : '{"vote":1,"claim":"c","evidence":"e"}'), 'Verify: x');
  assert.equal(split.ternary, -1); assert.ok(split.drift > 0);
  const strict = await nineMindsGate(async () => '{"vote":0,"claim":"","evidence":""}', 'Verify: x', { strict: true });
  assert.equal(strict.ternary, 0);
});

test('nine specialist model calls are strictly sequential', async () => {
  let active = 0;
  let maxActive = 0;
  let calls = 0;
  const result = await nineMindsGate(async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    calls += 1;
    await new Promise(resolve => setTimeout(resolve, 2));
    active -= 1;
    return '{"vote":1,"claim":"c","evidence":"e"}';
  }, 'Verify: sequential inference');
  assert.equal(calls, 9);
  assert.equal(maxActive, 1);
  assert.equal(result.inferences, 9);
  assert.equal(result.ternary, 1);
});
