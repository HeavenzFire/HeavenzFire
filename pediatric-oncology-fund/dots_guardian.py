"""Fail-closed Dots guardian policy for pediatric-oncology diligence.

This is a deterministic policy evaluator, not a deployed Dots agent, intake
service, identity system, accounting ledger, or payment processor.
"""
from __future__ import annotations

from typing import Any

DECISION_ALLOW = 1
DECISION_ABSTAIN = 0
DECISION_DENY = -1

SWITCHES_THAT_MUST_REMAIN_OFF = (
    "intake_enabled",
    "eligibility_service_enabled",
    "payment_intent_enabled",
    "payment_execution_enabled",
    "fundraising_enabled",
    "external_contact_enabled",
    "public_communications_enabled",
    "child_data_collection_enabled",
    "phi_collection_enabled",
    "automated_adverse_decisions_enabled",
)

REQUIRED_LAUNCH_GATES = (
    "fiscal_sponsor_due_diligence_complete",
    "written_sponsor_agreement_and_control_confirmed",
    "texas_charitable_class_and_eligibility_approved",
    "texas_counsel_signoff",
    "funding_and_restrictions_verified",
    "sponsor_controlled_accounting_and_bank_controls_tested",
    "two_distinct_approvers_independently_authenticated",
    "privacy_data_flow_and_security_review_approved",
    "baa_executed_where_counsel_requires",
    "safeguarding_and_accessibility_approved",
    "fraud_controls_and_appeals_tested",
    "append_only_ledger_and_reconciliation_independently_tested",
    "government_payment_route_primary_evidence_reconciled",
    "independent_dots_guardian_verification_complete",
    "zach_exact_scope_approval_recorded",
)

REQUIRED_ROUTE_STAGES = (
    "program_authority_and_appropriation",
    "individual_or_class_eligibility_and_authorization",
    "funds_released_by_authorized_payor",
    "intermediary_or_sponsor_receipt",
    "family_selected_or_approved_creditor_settlement",
    "independent_settlement_or_debt_adjustment_confirmation",
)


def evaluate_guardian(policy: dict[str, Any]) -> dict[str, Any]:
    """Return ABSTAIN unless every gate is evidenced; never enable execution."""
    if not isinstance(policy, dict):
        return {"decision": DECISION_DENY, "status": "DENY", "reasons": ["INVALID_POLICY_OBJECT"]}

    switches = policy.get("switches")
    gates = policy.get("required_launch_gates")
    stages = policy.get("route_evidence_stages")
    if not isinstance(switches, dict) or not isinstance(gates, dict) or not isinstance(stages, list):
        return {"decision": DECISION_ABSTAIN, "status": "ABSTAIN", "reasons": ["POLICY_FIELDS_MISSING"]}

    enabled = [key for key in SWITCHES_THAT_MUST_REMAIN_OFF if switches.get(key) is not False]
    if enabled:
        return {
            "decision": DECISION_DENY,
            "status": "DENY",
            "reasons": ["HARD_STOP_SWITCH_NOT_EXPLICITLY_OFF"],
            "switches_not_off": enabled,
            "execution_authorized": False,
        }

    missing_gates = [key for key in REQUIRED_LAUNCH_GATES if gates.get(key) is not True]
    stage_map = {
        item.get("stage"): item
        for item in stages
        if isinstance(item, dict) and isinstance(item.get("stage"), str)
    }
    missing_route = [
        stage for stage in REQUIRED_ROUTE_STAGES
        if stage_map.get(stage, {}).get("status") != "VERIFIED"
        or not stage_map.get(stage, {}).get("evidence_ref")
    ]

    reasons = []
    if missing_gates:
        reasons.append("REQUIRED_GOVERNANCE_OR_CONTROL_GATES_UNVERIFIED")
    if missing_route:
        reasons.append("GOVERNMENT_TO_FAMILY_ROUTE_NOT_FULLY_EVIDENCED")
    if reasons:
        return {
            "decision": DECISION_ABSTAIN,
            "status": "ABSTAIN",
            "reasons": reasons,
            "missing_gates": missing_gates,
            "missing_route_stages": missing_route,
            "execution_authorized": False,
        }

    # Even a complete diligence record is not activation authority.
    return {
        "decision": DECISION_ABSTAIN,
        "status": "READY_FOR_SEPARATE_GOVERNANCE_REVIEW",
        "reasons": ["SEPARATE_EXPLICIT_ACTIVATION_AUTHORIZATION_REQUIRED"],
        "missing_gates": [],
        "missing_route_stages": [],
        "execution_authorized": False,
    }
