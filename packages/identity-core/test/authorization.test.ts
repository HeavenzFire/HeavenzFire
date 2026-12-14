import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateAuthorization,
  type AuthorizationEvidence,
} from "../src/authorization.js";

const completeEvidence: AuthorizationEvidence = {
  subjectRef: "subj:test-01",
  action: "identity.profile.read",
  resource: "profile:test-01",
  expectedAudience: "heavenzfire.identity",
  observedAudience: "heavenzfire.identity",
  expectedOrigin: "https://identity.example.test",
  observedOrigin: "https://identity.example.test",
  proofValid: true,
  credentialRevoked: false,
  challengeExpired: false,
  algorithmKnown: true,
  capabilityGranted: true,
  sessionFresh: true,
};

test("allows only a complete, verified, scoped request", () => {
  assert.deepEqual(evaluateAuthorization(completeEvidence), {
    decision: 1,
    reason: "ALLOW_POLICY_SATISFIED",
    policyVersion: "heavenzfire.authz.v1",
  });
});

test("denies a wrong origin", () => {
  const result = evaluateAuthorization({
    ...completeEvidence,
    observedOrigin: "https://attacker.example.test",
  });
  assert.equal(result.decision, -1);
  assert.equal(result.reason, "WRONG_ORIGIN");
});

test("denies a wrong audience", () => {
  const result = evaluateAuthorization({
    ...completeEvidence,
    observedAudience: "other-service",
  });
  assert.equal(result.decision, -1);
  assert.equal(result.reason, "WRONG_AUDIENCE");
});

test("denies revoked credentials", () => {
  const result = evaluateAuthorization({
    ...completeEvidence,
    credentialRevoked: true,
  });
  assert.equal(result.decision, -1);
  assert.equal(result.reason, "REVOKED_CREDENTIAL");
});

test("abstains when mandatory evidence is missing", () => {
  const { proofValid: _proofValid, ...incomplete } = completeEvidence;
  const result = evaluateAuthorization(incomplete);
  assert.equal(result.decision, 0);
  assert.equal(result.reason, "MISSING_EVIDENCE");
});

test("abstains on an unknown algorithm", () => {
  const result = evaluateAuthorization({
    ...completeEvidence,
    algorithmKnown: false,
  });
  assert.equal(result.decision, 0);
  assert.equal(result.reason, "UNKNOWN_ALGORITHM");
});

test("denies an ungranted capability", () => {
  const result = evaluateAuthorization({
    ...completeEvidence,
    capabilityGranted: false,
  });
  assert.equal(result.decision, -1);
  assert.equal(result.reason, "CAPABILITY_NOT_GRANTED");
});
