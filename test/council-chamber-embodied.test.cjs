'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runEmbodiedCouncil } = require('../src/council-chamber/embodied-run.cjs');

test('768 emulated minds instantiate bodies, sense, act, and retain per-vote provenance', () => {
  const report = runEmbodiedCouncil({
    mindCount: 24,
    seed: 7,
    provenanceContext: {
      repository: 'HeavenzFire/HeavenzFire',
      sourceCommit: 'a'.repeat(40),
      baseCommit: 'b'.repeat(40),
      pullRequest: 393,
      pullRequestUrl: 'https://github.com/HeavenzFire/HeavenzFire/pull/393',
      workflowRunId: '123456789',
      workflowRunUrl: 'https://github.com/HeavenzFire/HeavenzFire/actions/runs/123456789'
    }
  });
  assert.equal(report.mindCount, 24);
  assert.equal(report.bodiesInstantiated, 24);
  assert.equal(report.actionsAttempted, 72);
  assert.equal(report.actionsExecuted, 48);
  assert.equal(report.policyDenialCount, 24);
  assert.equal(report.policyDenials.every(item => item.error === 'policy_deny' && item.reason === 'action_not_allowlisted'), true);
  assert.equal(report.actionProvenance.filter(item => item.action === 'move' && item.outcome.error === 'policy_deny').length, 24);
  assert.equal(report.failureCount, 0);
  assert.equal(report.provenanceRecordCount, 121);
  assert.equal(report.actionProvenance.length, 72);
  assert.equal(report.completeProvenanceCount, 121);
  assert.equal(report.incompleteProvenanceCount, 0);
  assert.equal(report.provenanceCoveragePercent, 100);
  const provenanceRecords = [
    ...report.bodyRecords, ...report.actionProvenance,
    ...report.voteProvenance, report.decisionProvenance
  ];
  assert.equal(provenanceRecords[0].previousSha256, '0'.repeat(64));
  assert.equal(provenanceRecords.at(-1).provenanceSha256, report.provenanceChainHeadSha256);
  for (let index = 1; index < provenanceRecords.length; index += 1) {
    assert.equal(provenanceRecords[index].previousSha256, provenanceRecords[index - 1].provenanceSha256);
  }
  assert.equal(provenanceRecords.every(record => record.actorId && record.personaId &&
    record.timestamp && record.inputsSha256 && record.sourceCommit &&
    record.pullRequestUrl && record.workflowRunUrl && record.provenanceSha256), true);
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
