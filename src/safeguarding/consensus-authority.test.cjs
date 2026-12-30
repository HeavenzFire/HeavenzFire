'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateConsensus, POLICY_VERSION } = require('./consensus-authority.cjs');

const evidenceDigest = 'a'.repeat(64);
const base = () => ({
  evidenceDigest,
  proposerId: 'proposer-1',
  gates: {
    tests_pass: true,
    security_review_pass: true,
    evidence_complete: true,
    reproducible: true,
    fresh: true,
  },
  invariants: [{ id: 'no-external-dispatch', mandatory: true, passed: true }],
  counterexamples: [],
  verifiers: [
    { identity: 'verifier-a', executionId: 'exec-a', isolationId: 'iso-a', evidenceDigest, decision: 'ACCEPT' },
    { identity: 'verifier-b', executionId: 'exec-b', isolationId: 'iso-b', evidenceDigest, decision: 'ACCEPT' },
  ],
});

test('accepts only complete matching evidence with two distinct verifier contexts', () => {
  const out = evaluateConsensus(base());
  assert.equal(out.policy, POLICY_VERSION);
  assert.equal(out.decision, 'ACCEPT');
  assert.equal(out.authority, 'DETERMINISTIC_CONSENSUS');
  assert.equal(out.mayAdvanceNamedInternalState, true);
  assert.equal(out.mayDispatchExternally, false);
});

test('reproduced counterexample denies', () => {
  const input = base();
  input.counterexamples.push({ reproduced: true });
  assert.equal(evaluateConsensus(input).decision, 'DENY');
});

test('failed mandatory invariant denies', () => {
  const input = base();
  input.invariants.push({ id: 'required', mandatory: true, passed: false });
  assert.equal(evaluateConsensus(input).decision, 'DENY');
});

test('failed mandatory gate denies', () => {
  const input = base();
  input.gates.security_review_pass = false;
  assert.equal(evaluateConsensus(input).decision, 'DENY');
});

test('missing gate abstains', () => {
  const input = base();
  delete input.gates.fresh;
  assert.equal(evaluateConsensus(input).decision, 'ABSTAIN');
});

test('duplicate verifier identity does not meet quorum', () => {
  const input = base();
  input.verifiers[1].identity = input.verifiers[0].identity;
  assert.equal(evaluateConsensus(input).decision, 'ABSTAIN');
});

test('proposer cannot verify own proposal', () => {
  const input = base();
  input.verifiers[1].identity = input.proposerId;
  assert.equal(evaluateConsensus(input).decision, 'ABSTAIN');
});

test('verifier disagreement abstains', () => {
  const input = base();
  input.verifiers[1].decision = 'REJECT';
  assert.equal(evaluateConsensus(input).decision, 'ABSTAIN');
});

test('verifier attestations for another digest do not count', () => {
  const input = base();
  input.verifiers[1].evidenceDigest = 'b'.repeat(64);
  assert.equal(evaluateConsensus(input).decision, 'ABSTAIN');
});

test('malformed input abstains and no outcome grants external authority', () => {
  const out = evaluateConsensus(null);
  assert.equal(out.decision, 'ABSTAIN');
  assert.equal(out.mayAccuseOrIdentify, false);
  assert.equal(out.mayDeterminePersonalEligibility, false);
  assert.equal(out.mayMakeStatutoryOrLegalDeterminations, false);
  assert.equal(out.mayDispatchExternally, false);
});
