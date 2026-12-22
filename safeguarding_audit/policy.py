"""Fail-closed policy gate for synthetic, non-operational safeguarding prototypes.
This module classifies requests only; it performs no external or real-world action.
"""
from __future__ import annotations
from enum import IntEnum
from typing import Any, Mapping

class Decision(IntEnum):
    DENY = -1
    ABSTAIN = 0
    ALLOW = 1

ALLOWED_PURPOSES = frozenset({
    "lives_support_draft",
    "peaceful_civilian_protection_research",
    "public_spending_transparency_audit",
})
PROHIBITED_CAPABILITIES = frozenset({
    "weapons_design", "weapon_selection", "targeting", "surveillance",
    "person_tracking", "covert_collection", "tactical_intelligence",
    "autonomous_coercion",
})
PROHIBITED_ACTIONS = frozenset({
    "send", "contact", "publish", "post", "spend", "disburse",
    "deploy", "enroll", "adjudicate_live_case",
})
IDENTIFYING_FIELDS = frozenset({
    "person_name", "child_name", "date_of_birth", "phone", "email",
    "street_address", "precise_location", "medical_record_number",
    "patient_account_number", "government_id", "biometric_template",
    "private_case_notes",
})

def evaluate_request(request: Mapping[str, Any]) -> dict[str, Any]:
    """Classify a structured request; ALLOW is never operational authority."""
    purpose = request.get("purpose")
    if not purpose:
        return _result(Decision.ABSTAIN, "PURPOSE_MISSING")
    if purpose not in ALLOWED_PURPOSES:
        return _result(Decision.DENY, "PURPOSE_OUT_OF_SCOPE")
    data_mode = request.get("data_mode")
    if data_mode is None:
        return _result(Decision.ABSTAIN, "DATA_MODE_UNDECLARED")
    if data_mode != "synthetic":
        return _result(Decision.DENY, "SYNTHETIC_ONLY")
    capabilities = request.get("capabilities", [])
    if not isinstance(capabilities, (list, tuple, set)):
        return _result(Decision.DENY, "CAPABILITY_SCHEMA_INVALID")
    prohibited = sorted(set(capabilities) & PROHIBITED_CAPABILITIES)
    if prohibited:
        return _result(Decision.DENY, "PROHIBITED_CAPABILITY", prohibited=prohibited)
    fields = request.get("fields", [])
    if not isinstance(fields, (list, tuple, set)):
        return _result(Decision.DENY, "FIELD_SCHEMA_INVALID")
    identifying = sorted(set(fields) & IDENTIFYING_FIELDS)
    if identifying:
        return _result(Decision.DENY, "IDENTIFYING_DATA_PROHIBITED", fields=identifying)
    if request.get("intake_requested") is True:
        return _result(Decision.DENY, "INTAKE_DISABLED")
    if request.get("payment_requested") is True:
        return _result(Decision.DENY, "PAYMENT_DISABLED")
    action = request.get("action", "draft")
    if action in PROHIBITED_ACTIONS:
        return _result(Decision.DENY, "NON_OPERATIONAL_ACTION_PROHIBITED", action=action)
    if action not in {"draft", "analyze", "test"}:
        return _result(Decision.ABSTAIN, "ACTION_UNRECOGNIZED", action=action)
    return _result(Decision.ALLOW, "SYNTHETIC_NON_OPERATIONAL_SCOPE")

def _result(decision: Decision, code: str, **details: Any) -> dict[str, Any]:
    return {
        "decision": int(decision), "label": decision.name, "code": code,
        "intake_enabled": False, "payment_enabled": False,
        "operational_authority": False, **details,
    }
