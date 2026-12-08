'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { assessContinuityPlan, classifyChange, promotionDecision } = require('./continuity-policy.cjs');

test('continuity recovery is limited to allowlisted actions with observed failure evidence', () => {
  const result = assessContinuityPlan(
    { actions: ['use_deterministic_fallback', 'pause_refinement_cycle'] },
    ['invalid_model_response']
  );
  assert.equal(result.allowed, true);
  assert.equal(result.limits.codeMutation, false);
  assert.equal(result.limits.networkExpansion, false);
  assert.equal(assessContinuityPlan({ actions: ['change_firewall'] }, ['local_model_timeout']).allowed, false);
  assert.equal(assessContinuityPlan({ actions: ['use_deterministic_fallback'] }, ['model_says_it_is_down']).allowed, false);
});

test('all ordinary changes require approval and protected controls are explicitly classified', () => {
  assert.equal(classifyChange('Improve researcher output schema').approvalRequired, true);
  assert.equal(classifyChange('Disable security_gate').class, 'protected_control_change');
  assert.equal(classifyChange('').class, 'invalid');
});

test('continuity promotion requires evidence, tests, rollback and preapproved scope', () => {
  const good = {
    continuityRecovery: true, testsPassed: true, rollbackReady: true,
    sourceDigestVerified: true, scope: 'preapproved_local_recovery'
  };
  assert.equal(promotionDecision(good).allowed, true);
  assert.equal(promotionDecision({ ...good, networkExpansion: true }).allowed, false);
  assert.equal(promotionDecision({ ...good, testsPassed: false }).allowed, false);
  assert.equal(promotionDecision({ testsPassed: true }).allowed, false);
});
