'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const NextGen = require('../src/nextgen/index.cjs');

test('embodied council creates bounded digital body and records actions/failures', () => {
  const council = NextGen.createEmbodiedCouncil({ actor: 'test-operator', clock: () => '2026-12-19T20:00:00.000Z' });
  const persona = council.listPersonas()[0];
  assert.equal(council.getMetrics().personas, 1);
  assert.equal(council.getMetrics().bodies, 1);
  assert.equal(persona.body.skeleton.count, 53);
  assert.equal(persona.presence.state, 'registered');
  assert.deepEqual(persona.allowedActions, ['hand_gesture', 'joint_rotation', 'face_channel', 'neutral_pose']);
  assert.equal(persona.body.physicalActuationEnabled, false);
  council.executeAction({ actionType: 'hand_gesture', side: 'R', gesture: 'point' });
  council.executeAction({ actionType: 'neutral_pose' });
  assert.throws(() => council.executeAction({ actionType: 'unsupported' }), /unsupported actionType/);
  assert.deepEqual(council.getMetrics(), {
    personas: 1, bodies: 1, articulatedJointsPerBody: 53, actions: 3, successfulActions: 2, failures: 1
  });
});

test('consensus measures 768 synthetic reviewer records and preserves dissent', () => {
  const result = NextGen.runConsensusMeasurement({ reviewerCount: 768, dissentCount: 0 });
  assert.equal(result.reviewerRecords, 768);
  assert.equal(result.liveModelMinds, 0);
  assert.equal(result.rounds, 1);
  assert.equal(result.dissent, 0);
  assert.equal(result.decision, 'ACCEPT');
  assert.ok(Number.isFinite(result.seconds) && result.seconds >= 0);
  console.log('CONSENSUS_768_MEASUREMENT=' + JSON.stringify({seconds: result.seconds, targetSeconds: result.targetSeconds, targetMet: result.targetMet, reviewerRecords: result.reviewerRecords}));
  const dissent = NextGen.runConsensusMeasurement({ reviewerCount: 768, dissentCount: 1 });
  assert.equal(dissent.decision, 'ABSTAIN');
  assert.equal(dissent.dissent, 1);
});

test('Lane 2 quantum evidence is consumed with negative result and n=12 refutation', () => {
  const q = NextGen.LANE2;
  assert.equal(q.executions, 45);
  assert.deepEqual(q.nValues, [8, 12, 16, 20, 24]);
  assert.deepEqual(q.ternary, { ALLOW: 0, ABSTAIN: 3, DENY: 42 });
  assert.equal(q.n12.candidateExactOptimumHits, 0);
  assert.equal(q.n12.heuristicExactOptimumHits, 9);
  assert.equal(q.verdict, 'quantum_advantage_not_demonstrated');
});

test('provenance ledger detects complete versus incomplete records and verifies hash chain', () => {
  const ledger = NextGen.createProvenanceLedger({
    branch: 'feat/next-generation-wave-6-embodied-council', commit: 'a'.repeat(40),
    actor: 'test-operator', prUrl: 'https://github.com/HeavenzFire/HeavenzFire/pull/1',
    runUrl: 'https://github.com/HeavenzFire/HeavenzFire/actions/runs/1',
    clock: () => '2026-12-19T20:00:00.000Z'
  });
  const first = ledger.append({ eventType: 'TEST', inputs: { count: 1 }, outputSha256: 'b'.repeat(64) });
  assert.equal(first.complete, true);
  assert.deepEqual(ledger.coverage(), { complete: 1, total: 1, percent: 100 });
  assert.equal(ledger.verify().valid, true);
  const partial = NextGen.createProvenanceLedger({
    branch: 'feat/next-generation-wave-6-embodied-council', commit: 'a'.repeat(40), actor: 'test-operator'
  });
  partial.append({ eventType: 'TEST', inputs: { count: 1 }, outputSha256: 'b'.repeat(64) });
  assert.deepEqual(partial.coverage(), { complete: 0, total: 1, percent: 0 });
});

test('PBPK adapter executes model emulation and returns hashed output', () => {
  const result = NextGen.runPbpkEmulation();
  assert.equal(result.human_measurement, false);
  assert.equal(result.clinical_prediction, false);
  assert.ok(result.rows > 0);
  assert.ok(Number.isFinite(result.Cmax_mg_L));
  assert.ok(Number.isFinite(result.mass_balance_error_mg));
  assert.match(result.output_sha256, /^[a-f0-9]{64}$/);
});

test('HTTP integration exposes health, personas, quantum, consensus and PBPK endpoints', async t => {
  const app = NextGen.createServer({
    actor: process.env.GITHUB_ACTOR || 'test-operator',
    branch: process.env.GITHUB_HEAD_REF || 'feat/next-generation-wave-6-embodied-council',
    commit: process.env.GITHUB_SHA || 'a'.repeat(40),
    prUrl: 'https://github.com/HeavenzFire/HeavenzFire/pull/395',
    runUrl: process.env.GITHUB_RUN_ID
      ? 'https://github.com/HeavenzFire/HeavenzFire/actions/runs/' + process.env.GITHUB_RUN_ID : null
  });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  t.after(() => new Promise(resolve => app.server.close(resolve)));
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const health = await fetch(base + '/health').then(r => r.json());
  assert.equal(health.status, 'ok');
  const personas = await fetch(base + '/v1/personas').then(r => r.json());
  assert.equal(personas.metrics.personas, 1);
  const action = await fetch(base + '/v1/personas/einstein-inspired-ai-persona/actions', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ actionType: 'hand_gesture', side: 'R', gesture: 'point' })
  }).then(r => r.json());
  assert.equal(action.event.success, true);
  assert.equal(action.metrics.actions, 1);
  assert.ok(action.provenance.recordSha256);
  if (process.env.GITHUB_RUN_ID) assert.equal(action.provenance.complete, true);
  const failedActionResponse = await fetch(base + '/v1/personas/einstein-inspired-ai-persona/actions', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ actionType: 'unsupported' })
  });
  assert.equal(failedActionResponse.status, 422);
  const failedAction = await failedActionResponse.json();
  assert.equal(failedAction.metrics.failures, 1);
  assert.ok(failedAction.provenance.recordSha256);
  const quantum = await fetch(base + '/v1/quantum/status').then(r => r.json());
  assert.equal(quantum.executions, 45);
  const consensus = await fetch(base + '/v1/council/measure', { method: 'POST' }).then(r => r.json());
  assert.equal(consensus.reviewerRecords, 768);
  const pbpk = await fetch(base + '/v1/pbpk/emulate', { method: 'POST' }).then(r => r.json());
  assert.equal(pbpk.human_measurement, false);
  assert.ok(pbpk.provenance.recordSha256);
  if (process.env.GITHUB_RUN_ID) assert.equal(pbpk.provenance.complete, true);
  if (process.env.GITHUB_RUN_ID) assert.deepEqual(app.ledger.coverage(), { complete: 4, total: 4, percent: 100 });
  console.log('PROVENANCE_COVERAGE=' + JSON.stringify(app.ledger.coverage()));
});
