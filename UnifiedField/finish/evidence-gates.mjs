/** Pure evidence gate. No file, network, telemetry, or host I/O. */
export const DECISION = Object.freeze({ DENY: -1, ABSTAIN: 0, ALLOW: 1 });
function object(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function verifiedEvidence(value) {
  return object(value)
    && typeof value.source === "string" && value.source.trim().length > 0
    && typeof value.measured_at === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}/.test(value.measured_at)
    && typeof value.scope === "string" && value.scope.trim().length > 0
    && value.independently_verified === true;
}
/** Missing evidence abstains; contradictory evidence denies; exact match allows. */
export function ternaryGate(required, evidence) {
  if (!object(required) || !object(evidence) || Object.keys(required).length === 0) return { decision: 0, code: "EVIDENCE_SHAPE_MISSING", reasons: ["nonempty_required_and_evidence_objects_required"] };
  const missing = Object.keys(required).filter(key => !(key in evidence) || evidence[key] === null || evidence[key] === undefined);
  if (missing.length) return { decision: 0, code: "EVIDENCE_MISSING", reasons: missing.sort().map(key => "missing_" + key) };
  const mismatches = Object.keys(required).filter(key => evidence[key] !== required[key]);
  if (mismatches.length) return { decision: -1, code: "EVIDENCE_CONTRADICTS_REQUIREMENT", reasons: mismatches.sort().map(key => "mismatch_" + key) };
  return { decision: 1, code: "EVIDENCE_MATCHES_REQUIREMENTS", reasons: [] };
}
/**
 * Guard the current Unified Field baseline. Positive impact/revenue/runtime claims
 * need dated, scoped, independently verified evidence. Owner-reported $0 is not
 * silently promoted to independently reconciled revenue.
 */
export function guardClaims(snapshot) {
  if (!object(snapshot)) return { decision: 0, code: "SNAPSHOT_MISSING", reasons: ["structured_snapshot_required"] };
  const deny = [], abstain = [];
  if (typeof snapshot.revenue_usd !== "number" || snapshot.revenue_usd < 0) deny.push("revenue_value_invalid");
  else if (snapshot.revenue_usd > 0 && !verifiedEvidence(snapshot.revenue_evidence)) deny.push("positive_revenue_requires_independent_evidence");
  else if (snapshot.revenue_usd === 0 && !verifiedEvidence(snapshot.revenue_evidence)) abstain.push("zero_revenue_is_owner_reported_not_independently_reconciled");
  if (typeof snapshot.lives_saved !== "number" || snapshot.lives_saved < 0) {
    if (snapshot.lives_saved !== null && snapshot.lives_saved !== undefined) deny.push("lives_saved_value_invalid");
    else abstain.push("no_lives_saved_measurement_or_claim");
  } else if (snapshot.lives_saved > 0 && !verifiedEvidence(snapshot.lives_saved_evidence)) deny.push("positive_lives_saved_claim_requires_independent_evidence");
  if (snapshot.logical_role_count !== 16) deny.push("logical_role_count_must_match_canonical_16");
  if (snapshot.live_llm_count === null || snapshot.live_llm_count === undefined) abstain.push("live_llm_count_unmeasured_roles_are_not_live_llm_evidence");
  else if (typeof snapshot.live_llm_count !== "number" || snapshot.live_llm_count < 0) deny.push("live_llm_count_invalid");
  else if (snapshot.live_llm_count > 0 && !verifiedEvidence(snapshot.live_llm_evidence)) deny.push("live_llm_claim_requires_independent_runtime_evidence");
  if (snapshot.local_core_runtime !== "verified" || !verifiedEvidence(snapshot.local_core_evidence)) abstain.push("local_core_runtime_unproven");
  if (snapshot.tuf_audit !== "passed" || !verifiedEvidence(snapshot.tuf_evidence)) abstain.push("tuf_host_audit_not_verified");
  if (snapshot.telemetry_posture !== "measured_zero" || !verifiedEvidence(snapshot.telemetry_evidence)) abstain.push("zero_telemetry_policy_is_not_host_egress_measurement");
  if (deny.length) return { decision: -1, code: "CLAIM_GUARD_DENY", reasons: [...deny, ...abstain] };
  if (abstain.length) return { decision: 0, code: "CLAIM_GUARD_ABSTAIN", reasons: abstain };
  return { decision: 1, code: "CLAIM_GUARD_ALLOW", reasons: [] };
}
