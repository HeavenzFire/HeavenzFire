import test from "node:test";
import assert from "node:assert/strict";
import { DECISION, ternaryGate, guardClaims } from "./evidence-gates.mjs";
test("ternary gate returns +1 only for exact evidence match", () => assert.equal(ternaryGate({ scope: "FY2026" }, { scope: "FY2026" }).decision, DECISION.ALLOW));
test("missing or empty evidence criteria return 0 ABSTAIN", () => { assert.equal(ternaryGate({ scope: "FY2026" }, {}).decision, DECISION.ABSTAIN); assert.equal(ternaryGate({}, {}).decision, DECISION.ABSTAIN); });
test("contradictory evidence returns -1 DENY", () => assert.equal(ternaryGate({ scope: "FY2026" }, { scope: "FY2025" }).decision, DECISION.DENY));
test("owner-reported zero revenue remains an abstention without ledger reconciliation", () => {
  const r = guardClaims({ revenue_usd: 0, lives_saved: null, logical_role_count: 16, live_llm_count: null, local_core_runtime: "unproven", tuf_audit: "not_run", telemetry_posture: "policy_only" });
  assert.equal(r.decision, DECISION.ABSTAIN);
  assert.ok(r.reasons.includes("zero_revenue_is_owner_reported_not_independently_reconciled"));
});
test("unsupported positive revenue is denied", () => {
  const r = guardClaims({ revenue_usd: 1, lives_saved: null, logical_role_count: 16, live_llm_count: null });
  assert.equal(r.decision, DECISION.DENY);
  assert.ok(r.reasons.includes("positive_revenue_requires_independent_evidence"));
});
test("unsupported positive lives-saved claim is denied", () => {
  const r = guardClaims({ revenue_usd: 0, lives_saved: 1, logical_role_count: 16, live_llm_count: null });
  assert.equal(r.decision, DECISION.DENY);
  assert.ok(r.reasons.includes("positive_lives_saved_claim_requires_independent_evidence"));
});
test("sixteen logical roles do not imply sixteen live LLMs", () => {
  const r = guardClaims({ revenue_usd: 0, lives_saved: null, logical_role_count: 16, live_llm_count: null });
  assert.equal(r.decision, DECISION.ABSTAIN);
  assert.ok(r.reasons.includes("live_llm_count_unmeasured_roles_are_not_live_llm_evidence"));
});
test("local core and TUF remain abstentions without evidence", () => {
  const r = guardClaims({ revenue_usd: 0, lives_saved: null, logical_role_count: 16, live_llm_count: null, local_core_runtime: "verified", tuf_audit: "passed" });
  assert.ok(r.reasons.includes("local_core_runtime_unproven"));
  assert.ok(r.reasons.includes("tuf_host_audit_not_verified"));
});
test("zero telemetry cannot be called measured without host evidence", () => {
  const r = guardClaims({ revenue_usd: 0, lives_saved: null, logical_role_count: 16, live_llm_count: null, telemetry_posture: "measured_zero" });
  assert.ok(r.reasons.includes("zero_telemetry_policy_is_not_host_egress_measurement"));
});
