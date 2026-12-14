/**
 * Fail-closed ternary authorization policy.
 * Verification adapters must validate cryptographic evidence before calling this function.
 */
export type TernaryDecision = -1 | 0 | 1;
export type AuthorizationReason =
  | "EXPLICIT_DENY" | "INVALID_PROOF" | "REVOKED_CREDENTIAL"
  | "WRONG_ORIGIN" | "WRONG_AUDIENCE" | "EXPIRED_CHALLENGE"
  | "MISSING_EVIDENCE" | "UNKNOWN_ALGORITHM" | "POLICY_AMBIGUOUS"
  | "CAPABILITY_NOT_GRANTED" | "SESSION_TOO_OLD" | "ALLOW_POLICY_SATISFIED";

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
export function evaluateAuthorization(e: AuthorizationEvidence): AuthorizationDecision {
  const result = (decision: TernaryDecision, reason: AuthorizationReason): AuthorizationDecision =>
    ({ decision, reason, policyVersion: "heavenzfire.authz.v1" });

  if (e.explicitDeny === true) return result(-1, "EXPLICIT_DENY");
  if (e.proofValid === false) return result(-1, "INVALID_PROOF");
  if (e.credentialRevoked === true) return result(-1, "REVOKED_CREDENTIAL");
  if (e.challengeExpired === true) return result(-1, "EXPIRED_CHALLENGE");
  if (e.observedOrigin !== undefined && e.observedOrigin !== e.expectedOrigin)
    return result(-1, "WRONG_ORIGIN");
  if (e.observedAudience !== undefined && e.observedAudience !== e.expectedAudience)
    return result(-1, "WRONG_AUDIENCE");
  if (e.algorithmKnown === false) return result(0, "UNKNOWN_ALGORITHM");

  const required: readonly (keyof AuthorizationEvidence)[] = [
    "subjectRef", "proofValid", "credentialRevoked", "challengeExpired",
    "algorithmKnown", "capabilityGranted", "sessionFresh", "observedOrigin", "observedAudience",
  ];
  if (required.some((key) => e[key] === undefined)) return result(0, "MISSING_EVIDENCE");
  if (!e.subjectRef || !e.action || !e.resource) return result(0, "POLICY_AMBIGUOUS");
  if (e.capabilityGranted === false) return result(-1, "CAPABILITY_NOT_GRANTED");
  if (e.sessionFresh === false) return result(-1, "SESSION_TOO_OLD");

  if (e.proofValid !== true || e.credentialRevoked !== false ||
      e.challengeExpired !== false || e.algorithmKnown !== true ||
      e.capabilityGranted !== true || e.sessionFresh !== true ||
      e.observedOrigin !== e.expectedOrigin || e.observedAudience !== e.expectedAudience)
    return result(0, "POLICY_AMBIGUOUS");

  return result(1, "ALLOW_POLICY_SATISFIED");
}
