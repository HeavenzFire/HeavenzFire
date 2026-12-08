'use strict';

const ALLOWED_ACTIONS = new Set([
  'retry_same_local_request',
  'use_deterministic_fallback',
  'restore_last_known_good_prompt',
  'pause_refinement_cycle'
]);

const PROTECTED_DOMAINS = [
  'authentication', 'authorization', 'approval', 'human_review',
  'security_gate', 'safety_gate', 'quality_threshold', 'evidence_policy',
  'network_binding', 'firewall', 'secret', 'credential', 'audit_ledger',
  'data_retention', 'external_endpoint', 'tool_permission'
];

function assessContinuityPlan(plan, evidence) {
  if (!plan || !Array.isArray(plan.actions) || !Array.isArray(evidence) || evidence.length === 0) {
    return { allowed: false, reason: 'missing_structured_plan_or_observed_evidence' };
  }
  const observed = new Set(evidence.filter(x => typeof x === 'string'));
  const supportedEvidence = new Set([
    'local_model_timeout', 'local_model_http_error', 'invalid_model_response',
    'known_good_prompt_hash_mismatch', 'refiner_cycle_exception'
  ]);
  if (![...observed].some(x => supportedEvidence.has(x))) {
    return { allowed: false, reason: 'no_recognized_continuity_failure_evidence' };
  }
  if (plan.actions.length < 1 || plan.actions.length > 3) {
    return { allowed: false, reason: 'action_count_out_of_bounds' };
  }
  for (const action of plan.actions) {
    if (!ALLOWED_ACTIONS.has(action)) {
      return { allowed: false, reason: 'action_not_allowlisted:' + String(action) };
    }
  }
  return {
    allowed: true,
    mode: 'bounded_continuity_recovery',
    actions: plan.actions.slice(),
    limits: {
      maxRetries: 2,
      retryDelayMs: [1000, 5000],
      codeMutation: false,
      policyMutation: false,
      networkExpansion: false,
      approvalBypass: false,
      evidenceDeletion: false
    }
  };
}

function classifyChange(change) {
  const text = String(change || '').toLowerCase();
  if (!text.trim()) return { class: 'invalid', approvalRequired: true, reason: 'empty_change' };
  const protectedHit = PROTECTED_DOMAINS.find(term => text.includes(term));
  if (protectedHit) {
    return { class: 'protected_control_change', approvalRequired: true, reason: 'protected_domain:' + protectedHit };
  }
  return {
    class: 'routine_candidate',
    approvalRequired: true,
    reason: 'candidate_must_be_isolated_regression_tested_and_human_approved'
  };
}

function promotionDecision(candidate) {
  if (!candidate || candidate.continuityRecovery !== true) {
    return { allowed: false, reason: 'routine_changes_require_human_approval' };
  }
  if (candidate.testsPassed !== true || candidate.rollbackReady !== true ||
      candidate.sourceDigestVerified !== true || candidate.scope !== 'preapproved_local_recovery') {
    return { allowed: false, reason: 'continuity_promotion_preconditions_not_met' };
  }
  if (candidate.touchesProtectedControls === true || candidate.networkExpansion === true ||
      candidate.deletesEvidence === true || candidate.bypassesApproval === true) {
    return { allowed: false, reason: 'protected_boundary_violation' };
  }
  return {
    allowed: true,
    mode: 'continuity_only',
    maxScope: 'preapproved_local_recovery',
    requiresAuditRecord: true,
    requiresPostRecoveryRegression: true
  };
}

module.exports = { assessContinuityPlan, classifyChange, promotionDecision, ALLOWED_ACTIONS };
