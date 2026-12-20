'use strict';

// Independent semantic-review contract for Unified Field run reports.
// This validates reviewer output shape and provenance; it does not prove that cited evidence is true.
const REVIEW_SCHEMA = 'heavenzfire.semantic-review.v1';
const VERDICTS = new Set(['pass', 'fail', 'review_required']);
const CRITERION_STATUSES = new Set(['met', 'not_met', 'unknown']);

function parseSemanticReview(input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new TypeError('semantic review input must be non-empty JSON text');
  }
  let value;
  try {
    value = JSON.parse(input);
  } catch {
    throw new SyntaxError('semantic review must be strict JSON; markdown fences and prose are not accepted');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('semantic review must be a JSON object');
  }
  return value;
}

function validateSemanticReview(review, options = {}) {
  if (!review || typeof review !== 'object' || Array.isArray(review)) {
    throw new TypeError('review must be an object');
  }
  if (review.schema !== REVIEW_SCHEMA) throw new TypeError('unsupported semantic review schema');
  if (!VERDICTS.has(review.verdict)) throw new TypeError('verdict must be pass, fail, or review_required');
  if (typeof review.reviewerModel !== 'string' || !review.reviewerModel.trim()) {
    throw new TypeError('reviewerModel is required');
  }
  if (typeof review.reviewedAt !== 'string' || !Number.isFinite(Date.parse(review.reviewedAt))) {
    throw new TypeError('reviewedAt must be a valid date-time string');
  }
  const roleModels = Array.isArray(options.roleModels) ? options.roleModels : [];
  if (roleModels.filter(Boolean).includes(review.reviewerModel)) {
    throw new TypeError('reviewerModel must differ from every model used by the execution roles');
  }
  const required = Array.isArray(options.requiredCriteria) ? options.requiredCriteria : [];
  if (!required.length || required.some(id => typeof id !== 'string' || !id.trim())) {
    throw new TypeError('requiredCriteria must contain at least one non-empty criterion ID');
  }
  if (!Array.isArray(review.criteria)) throw new TypeError('criteria must be an array');
  if (!Array.isArray(review.unsupportedClaims)) throw new TypeError('unsupportedClaims must be an array');
  if (!Array.isArray(review.blockers)) throw new TypeError('blockers must be an array');

  const seen = new Set();
  const byId = new Map();
  for (const item of review.criteria) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new TypeError('each criterion must be an object');
    }
    if (typeof item.id !== 'string' || !item.id.trim()) throw new TypeError('criterion id is required');
    if (seen.has(item.id)) throw new TypeError('duplicate criterion: ' + item.id);
    seen.add(item.id);
    if (!CRITERION_STATUSES.has(item.status)) throw new TypeError('invalid status for criterion: ' + item.id);
    if (typeof item.evidence !== 'string' || !item.evidence.trim()) {
      throw new TypeError('criterion evidence is required: ' + item.id);
    }
    if (!Array.isArray(item.evidenceRefs) || item.evidenceRefs.length === 0 ||
        item.evidenceRefs.some(ref => typeof ref !== 'string' || !ref.trim())) {
      throw new TypeError('at least one evidence reference is required: ' + item.id);
    }
    byId.set(item.id, item);
  }

  const missingCriteria = required.filter(id => !byId.has(id));
  const unmetCriteria = required.filter(id => byId.has(id) && byId.get(id).status !== 'met');
  const unsupportedClaimCount = review.unsupportedClaims.length;
  const blockerCount = review.blockers.length;
  const evidenceComplete = required.every(id => {
    const item = byId.get(id);
    return item && item.evidence.trim() && item.evidenceRefs.length > 0;
  });
  const passed = review.verdict === 'pass' &&
    missingCriteria.length === 0 &&
    unmetCriteria.length === 0 &&
    evidenceComplete &&
    unsupportedClaimCount === 0 &&
    blockerCount === 0;

  return Object.freeze({
    schema: REVIEW_SCHEMA,
    reviewerModel: review.reviewerModel,
    verdict: review.verdict,
    semanticAssessmentPassed: passed,
    status: passed ? 'review_passed' : 'review_required',
    missingCriteria,
    unmetCriteria,
    unsupportedClaimCount,
    blockerCount,
    evidenceComplete,
    externalEvidenceStillRequiresHumanOrToolVerification: true
  });
}

module.exports = { REVIEW_SCHEMA, parseSemanticReview, validateSemanticReview };
