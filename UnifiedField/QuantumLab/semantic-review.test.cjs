'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { REVIEW_SCHEMA, parseSemanticReview, validateSemanticReview } = require('./semantic-review.cjs');

function validReview(overrides = {}) {
  return {
    schema: REVIEW_SCHEMA,
    verdict: 'pass',
    reviewerModel: 'independent-review-model',
    reviewedAt: '2026-12-03T12:00:00.000Z',
    criteria: [
      { id: 'acceptance-1', status: 'met', evidence: 'The implementation satisfies the stated interface contract.', evidenceRefs: ['UnifiedField/QuantumLab/README.md#contract'] },
      { id: 'acceptance-2', status: 'met', evidence: 'The regression suite covers the failure path.', evidenceRefs: ['UnifiedField/QuantumLab/semantic-review.test.cjs'] }
    ],
    unsupportedClaims: [],
    blockers: [],
    ...overrides
  };
}

test('strictly parses JSON and rejects markdown-wrapped output', () => {
  assert.deepEqual(parseSemanticReview(JSON.stringify(validReview())), validReview());
  assert.throws(() => parseSemanticReview('```json\n{}\n```'), /strict JSON/);
});

test('passes only when every required criterion is met with evidence references', () => {
  const result = validateSemanticReview(validReview(), {
    requiredCriteria: ['acceptance-1', 'acceptance-2'],
    roleModels: ['qwen2.5:0.5b', 'heavenzfire:latest']
  });
  assert.equal(result.semanticAssessmentPassed, true);
  assert.equal(result.status, 'review_passed');
  assert.equal(result.externalEvidenceStillRequiresHumanOrToolVerification, true);
});

test('keeps review required when a criterion is unknown or not met', () => {
  const review = validReview({
    criteria: [
      { id: 'acceptance-1', status: 'unknown', evidence: 'No runtime evidence available.', evidenceRefs: ['run-report.json'] },
      { id: 'acceptance-2', status: 'met', evidence: 'Test exists.', evidenceRefs: ['test.cjs'] }
    ]
  });
  const result = validateSemanticReview(review, { requiredCriteria: ['acceptance-1', 'acceptance-2'] });
  assert.equal(result.semanticAssessmentPassed, false);
  assert.deepEqual(result.unmetCriteria, ['acceptance-1']);
});

test('keeps review required for missing criteria, unsupported claims, or blockers', () => {
  const missing = validateSemanticReview(validReview(), { requiredCriteria: ['acceptance-1', 'acceptance-2', 'runtime-proof'] });
  assert.deepEqual(missing.missingCriteria, ['runtime-proof']);
  const unsupported = validateSemanticReview(validReview({ unsupportedClaims: [{ claim: 'All devices are connected', reason: 'No connection evidence' }] }), {
    requiredCriteria: ['acceptance-1', 'acceptance-2']
  });
  assert.equal(unsupported.semanticAssessmentPassed, false);
  const blocked = validateSemanticReview(validReview({ blockers: ['Live runtime was not reachable'] }), {
    requiredCriteria: ['acceptance-1', 'acceptance-2']
  });
  assert.equal(blocked.semanticAssessmentPassed, false);
});

test('rejects a reviewer model already used by execution roles', () => {
  assert.throws(() => validateSemanticReview(validReview(), {
    requiredCriteria: ['acceptance-1', 'acceptance-2'],
    roleModels: ['independent-review-model']
  }), /must differ/);
});

test('rejects duplicate criteria and criteria without evidence references', () => {
  const duplicate = validReview({
    criteria: [
      { id: 'acceptance-1', status: 'met', evidence: 'One.', evidenceRefs: ['a'] },
      { id: 'acceptance-1', status: 'met', evidence: 'Two.', evidenceRefs: ['b'] }
    ]
  });
  assert.throws(() => validateSemanticReview(duplicate, { requiredCriteria: ['acceptance-1'] }), /duplicate criterion/);
  const noRefs = validReview({
    criteria: [{ id: 'acceptance-1', status: 'met', evidence: 'Claim without source.', evidenceRefs: [] }]
  });
  assert.throws(() => validateSemanticReview(noRefs, { requiredCriteria: ['acceptance-1'] }), /evidence reference/);
});
