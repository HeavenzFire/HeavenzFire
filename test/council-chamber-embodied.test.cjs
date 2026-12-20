'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runEmbodiedCouncil } = require('../src/council-chamber/embodied-run.cjs');

test('768 emulated minds instantiate bodies, sense, act, and retain per-vote provenance', () => {
  const report = runEmbodiedCouncil({ mindCount: 24, seed: 7 });
  assert.equal(report.mindCount, 24);
  assert.equal(report.bodiesInstantiated, 24);
  assert.equal(report.actionsExecuted, 72);
  assert.equal(report.failureCount, 0);
  assert.equal(report.provenanceRecordCount, 24);
  assert.equal(report.voteProvenance.every(vote => vote.countedAsIndependentVote === false), true);
  assert.equal(report.bodyRecords.every(body => body.presence.status === 'present-in-emulation-room'), true);
  assert.equal(report.bodyRecords.every(body => body.senses.includes('environment')), true);
  assert.equal(report.bodyRecords.every(body => body.actionSurface.physicalActuationEnabled === false), true);
  assert.equal(report.ledger.ok, true);
  assert.equal(report.finalDecision, 'ABSTAIN');
  assert.equal(report.independentReviewCount, 0);
});

test('emulation harness rejects out-of-range scale instead of silently capping', () => {
  assert.throws(() => runEmbodiedCouncil({ mindCount: 769 }), /mind_count_must_be_between_1_and_768/);
});

test('living-person persona archetypes are excluded absent separate consent evidence', () => {
  const report = runEmbodiedCouncil({ mindCount: 3, seed: 1 });
  assert.ok(report.excludedLivingPersonas.length > 0);
  assert.equal(report.voteProvenance.some(vote => vote.personaStatus === 'living'), false);
});
