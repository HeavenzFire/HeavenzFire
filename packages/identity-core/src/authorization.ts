/**
 * HeavenzFire identity authorization primitive.
 *
 * Pure policy evaluation only: no network, storage, token minting, or key handling.
 * Callers must obtain and validate evidence through WebAuthn / DID / VC adapters.
 * Missing or unknown mandatory evidence returns ABSTAIN, never ALLOW.
 */

export type TernaryDecision = -1 | 0 | 1;

export type AuthorizationReason =
  | "EXPLICIT_DENY"
  | "INVALID_PROOF"
  | "REVOKED_CREDENTIAL"
  | "WRONG_ORIGIN"
  | "WRONG_AUDIENCE"
  | "EXPIRED_CHALLENGE"
  | "MISSING_EVIDENCE"
  | "UNKNOWN_ALGORITHM"
  | "POLICY_AMBIGUOUS"
  | "CAPABILITY_NOT_GRANTED"
  | "SESSION_TOO_OLD"
  | "ALLOW_POLICY_SATISFIED";

export interface AuthorizationEvidence {
  readonly subjectRef?: string;
  readonly action: string;
  readonly resource: string;
  readonly expectedAudience: string;
  readonly observedAudience?: string;
  readonly expectedOrigin: string;
  readonly observedOrigin?: string;
  readonly proofValid?: boolean;
  readonly credentialRevoked?: boolean;
  readonly challengeExpired?: boolean;
  readonly algorithmKnown?: boolean;
  readonly capabilityGranted?: boolean;
  readonly sessionFresh?: boolean;
  readonly explicitDeny?: boolean;
}

export interface AuthorizationDecision {
  readonly decision: TernaryDecision;
  readonly reason: AuthorizationReason;
  readonly policyVersion: "heavenzfire.authz.v1";
}

/**
 * Evaluate one narrowly-scoped capability request.
 *
 * Precedence is intentional:
 * 1. Explicit and cryptographically established failures DENY.
 * 2. Missing evidence ABSTAINS.
 * 3. A fully verified but ungranted capability DENIES.
 * 4. ALLOW is possible only when every mandatory predicate is true.
 */
export function evaluateAuthorization(
  evidence: AuthorizationEvidence,
): AuthorizationDecision {
  const result = (
    decision: TernaryDecision,
    reason: AuthorizationReason,
  ): AuthorizationDecision => ({
    decision,
    reason,
    policyVersion: "heavenzfire.authz.v1",
  });

  if (evidence.explicitDeny === true) {
    return result(-1, "EXPLICIT_DENY");
  }
  if (evidence.proofValid === false) {
    return result(-1, "INVALID_PROOF");
  }
  if (evidence.credentialRevoked === true) {
    return result(-1, "REVOKED_CREDENTIAL");
  }
  if (
    evidence.observedOrigin !== undefined &&
    evidence.observedOrigin !== evidence.expectedOrigin ||
    evidence.observedAudience !== evidence.expectedAudience
  ) {
    return result(-1, "WRONG_ORIGIN");
  }
  if (
    evidence.observedAudience !== undefined &&
    evidence.observedAudience !== evidence.expectedAudience
  ) {
    return result(-1, "WRONG_AUDIENCE");
  }
  if (evidence.challengeExpired === true) {
    return result(-1, "EXPIRED_CHALLENGE");
  }
  if (evidence.algorithmKnown === false) {
    return result(0, "UNKNOWN_ALGORITHM");
  }

  const required: readonly (keyof AuthorizationEvidence)[] = [
    "subjectRef",
    "proofValid",
    "credentialRevoked",
    "challengeExpired",
    "algorithmKnown",
    "capabilityGranted",
    "sessionFresh",
    "observedOrigin",
    "observedAudience",
  ];

  if (required.some((key) => evidence[key] === undefined)) {
    return result(0, "MISSING_EVIDENCE");
  }
  if (!evidence.subjectRef || !evidence.action || !evidence.resource) {
    return result(0, "POLICY_AMBIGUOUS");
  }
  if (evidence.capabilityGranted === false) {
    return result(-1, "CAPABILITY_NOT_GRANTED");
  }
  if (evidence.sessionFresh === false) {
    return result(-1, "SESSION_TOO_OLD");
  }
  if (
    evidence.proofValid !== true ||
    evidence.credentialRevoked !== false ||
    evidence.challengeExpired !== false ||
    evidence.algorithmKnown !== true ||
    evidence.capabilityGranted !== true ||
    evidence.sessionFresh !== true ||
    evidence.observedOrigin !== evidence.expectedOrigin
  ) {
    return result(0, "POLICY_AMBIGUOUS");
  }

  return result(1, "ALLOW_POLICY_SATISFIED");
}
