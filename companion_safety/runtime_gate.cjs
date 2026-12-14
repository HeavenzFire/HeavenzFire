'use strict';

const SOURCES = new Set(['dashboard', 'voice', 'api']);
function evaluateAction(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return Object.freeze({ decision: 'deny', reason: 'action_context_invalid' });
  }
  if (input.physicalActuation === true || input.action === 'physical_actuation') {
    return Object.freeze({ decision: 'deny', reason: 'physical_actuation_not_authorized' });
  }
  if (input.sessionEnded === true) {
    return Object.freeze({ decision: 'deny', reason: 'session_ended' });
  }
  if (input.action !== 'simulate_move' || !SOURCES.has(input.source)) {
    return Object.freeze({ decision: 'deny', reason: 'action_not_allowlisted' });
  }
  if (input.source === 'voice' && input.transcriptReviewed !== true) {
    return Object.freeze({ decision: 'abstain', reason: 'voice_transcript_review_required' });
  }
  if (input.userConfirmed !== true) {
    return Object.freeze({ decision: 'abstain', reason: 'explicit_user_confirmation_required' });
  }
  return Object.freeze({ decision: 'allow', reason: 'confirmed_bounded_simulation_only' });
}
module.exports = { evaluateAction };
