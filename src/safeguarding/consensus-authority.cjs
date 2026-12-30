'use strict';

const POLICY_VERSION = 'safeguarding-consensus-v1';
const REQUIRED_GATES = Object.freeze([
  'tests_pass',
  'security_review_pass',
  'evidence_complete',
  'reproducible',
  'fresh',
]);

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonEmpty = value => typeof value === 'string' && value.trim().length > 0;
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function result(decision, reason, evidenceDigest = null) {
  return Object.freeze({
    policy: POLICY_VERSION,
    decision,
    reason,
    evidenceDigest,
    authority: 'DETERMINISTIC_CONSENSUS',
    mayAdvanceNamedInternalState: decision === 'ACCEPT',
    mayAccuseOrIdentify: false,
    mayDeterminePersonalEligibility: false,
    mayMakeStatutoryOrLegalDeterminations: false,
    mayDispatchExternally: false,
  });
}

/**
 * Pure policy evaluator. It has no I/O, network, signing, storage, or dispatch
 * capability. ACCEPT authorizes only the named internal state transition.
 * Missing/invalid evidence abstains; failed mandatory evidence denies.
 */
function evaluateConsensus(input) {
  if (!isObject(input) || !digest(input.evidenceDigest) ||
      !nonEmpty(input.proposerId) || !isObject(input.gates) ||
      !Array.isArray(input.invariants) || !Array.isArray(input.counterexamples) ||
      !Array.isArray(input.verifiers)) {
    return result('ABSTAIN', 'MALFORMED_OR_INCOMPLETE_INPUT');
  }

  if (input.counterexamples.some(item => isObject(item) && item.reproduced === true)) {
    return result('DENY', 'REPRODUCED_COUNTEREXAMPLE', input.evidenceDigest);
  }

  if (input.invariants.some(item => isObject(item) && item.mandatory === true && item.passed === false)) {
    return result('DENY', 'MANDATORY_INVARIANT_FAILED', input.evidenceDigest);
  }

  for (const gate of REQUIRED_GATES) {
    if (input.gates[gate] === false) {
      return result('DENY', 'MANDATORY_GATE_FAILED:' + gate, input.evidenceDigest);
    }
    if (input.gates[gate] !== true) {
      return result('ABSTAIN', 'MANDATORY_GATE_UNKNOWN:' + gate, input.evidenceDigest);
    }
  }

  const accepts = input.verifiers.filter(v =>
    isObject(v) &&
    v.decision === 'ACCEPT' &&
    v.evidenceDigest === input.evidenceDigest &&
    nonEmpty(v.identity) &&
    nonEmpty(v.executionId) &&
    nonEmpty(v.isolationId) &&
    v.identity !== input.proposerId
  );

  const rejected = input.verifiers.some(v =>
    isObject(v) &&
    v.decision === 'REJECT' &&
    v.evidenceDigest === input.evidenceDigest
  );
  if (rejected) {
    return result('ABSTAIN', 'VERIFIER_DISAGREEMENT_REQUIRES_RECONCILIATION', input.evidenceDigest);
  }

  const distinct = (field) => new Set(accepts.map(v => v[field])).size === accepts.length;
  if (accepts.length < 2 ||
      !distinct('identity') ||
      !distinct('executionId') ||
      !distinct('isolationId')) {
    return result('ABSTAIN', 'INDEPENDENT_VERIFIER_QUORUM_NOT_MET', input.evidenceDigest);
  }

  return result('ACCEPT', 'ALL_MANDATORY_GATES_AND_VERIFIER_QUORUM_PASSED', input.evidenceDigest);
}

module.exports = { POLICY_VERSION, REQUIRED_GATES, evaluateConsensus };
