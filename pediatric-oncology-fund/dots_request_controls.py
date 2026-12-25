"""Synthetic-only Dots request-control preflight; not a deployed service.

This code does not authenticate identities, store PHI securely, or move money.
Callers must supply independently authenticated assertions and a genuinely
append-only ledger adapter. Never pass real family records to this module.
"""
from __future__ import annotations
from datetime import datetime, timezone
import hashlib, json, re
from typing import Any, Callable

ALLOW, ABSTAIN, DENY = 1, 0, -1
FAP_STATES = {"APPROVED", "DENIED", "PENDING", "NOT_APPLICABLE", "NOT_CHECKED"}
FORBIDDEN_KEYS = {
    "child_name", "patient_name", "date_of_birth", "dob", "ssn",
    "social_security_number", "medical_record_number", "mrn", "diagnosis",
    "medical_record", "clinical_notes", "insurance_member_id", "bank_account",
    "routing_number", "payment_card",
}
PATTERNS = (
    ("SSN_PATTERN_DETECTED", re.compile(r"(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)")),
    ("MEDICAL_RECORD_IDENTIFIER_PATTERN_DETECTED", re.compile(r"(?i)\b(?:MRN|medical record number)\s*[:#-]?\s*[A-Z0-9-]{5,}\b")),
    ("FINANCIAL_ACCOUNT_PATTERN_DETECTED", re.compile(r"(?i)\b(?:account|routing)\s*(?:number|#)?\s*[:#-]?\s*\d{6,}\b")),
)

def _walk(value: Any):
    if isinstance(value, dict):
        for key, child in value.items():
            yield str(key), child
            yield from _walk(child)
    elif isinstance(value, list):
        for child in value:
            yield from _walk(child)

def detect_prohibited_data(payload: Any) -> list[str]:
    """Return safe reason codes only; never return matched values."""
    reasons=set()
    for key, value in _walk(payload):
        if key.lower() in FORBIDDEN_KEYS:
            reasons.add("PROHIBITED_SENSITIVE_FIELD")
        if isinstance(value, str):
            for code, pattern in PATTERNS:
                if pattern.search(value):
                    reasons.add(code)
    return sorted(reasons)

def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def verify_evidence_manifest(manifest: Any) -> tuple[int, list[str]]:
    if not isinstance(manifest, list) or not manifest:
        return ABSTAIN, ["EVIDENCE_MANIFEST_MISSING"]
    for item in manifest:
        if not isinstance(item, dict):
            return DENY, ["EVIDENCE_MANIFEST_ENTRY_INVALID"]
        data, digest, evidence_ref = item.get("content_bytes"), item.get("sha256"), item.get("evidence_ref")
        if not isinstance(data, bytes) or not isinstance(digest, str) or not isinstance(evidence_ref, str) or not evidence_ref:
            return ABSTAIN, ["EVIDENCE_BYTES_DIGEST_OR_REFERENCE_MISSING"]
        if not re.fullmatch(r"[0-9a-f]{64}", digest):
            return DENY, ["EVIDENCE_DIGEST_FORMAT_INVALID"]
        if sha256_hex(data) != digest:
            return DENY, ["EVIDENCE_HASH_MISMATCH"]
    return ALLOW, []

def canonical_manifest_digest(manifest: Any) -> str | None:
    if not isinstance(manifest, list) or not manifest or any(not isinstance(x, dict) for x in manifest):
        return None
    safe = [{"sha256": x.get("sha256"), "evidence_ref": x.get("evidence_ref")} for x in manifest]
    return hashlib.sha256(json.dumps(safe, sort_keys=True, separators=(",", ":")).encode()).hexdigest()

def validate_fap_first(fap: Any) -> tuple[int, list[str]]:
    if not isinstance(fap, dict):
        return ABSTAIN, ["FAP_EVIDENCE_MISSING"]
    status=fap.get("status")
    if status not in FAP_STATES:
        return DENY, ["FAP_STATUS_INVALID"]
    if status in {"NOT_CHECKED", "PENDING"}:
        return ABSTAIN, ["FAP_ROUTE_UNRESOLVED"]
    if status == "NOT_APPLICABLE" and not (fap.get("reviewer_id") and fap.get("written_reason")):
        return ABSTAIN, ["FAP_EXCEPTION_REQUIRES_HUMAN_REVIEW"]
    if status in {"APPROVED", "DENIED"} and not (fap.get("evidence_ref") and fap.get("reviewer_id")):
        return ABSTAIN, ["FAP_OUTCOME_LACKS_EVIDENCE_OR_REVIEWER"]
    return ALLOW, []

def validate_dual_approval(approvals: Any, binding: dict[str, Any],
                           now: datetime | None = None) -> tuple[int, list[str]]:
    if not isinstance(approvals, list) or len(approvals)<2:
        return ABSTAIN, ["TWO_APPROVALS_REQUIRED"]
    now=now or datetime.now(timezone.utc)
    subjects=[]
    fields=("payee_id","amount_minor","currency","purpose","funding_restriction","evidence_digest")
    for approval in approvals[:2]:
        if not isinstance(approval,dict):
            return DENY, ["APPROVAL_ENVELOPE_INVALID"]
        if approval.get("authenticated") is not True or not approval.get("subject_id"):
            return ABSTAIN, ["APPROVER_IDENTITY_NOT_AUTHENTICATED"]
        if approval.get("role") not in {"sponsor_finance_approver","sponsor_program_approver"}:
            return DENY, ["APPROVER_ROLE_NOT_AUTHORIZED"]
        if any(approval.get(k)!=binding.get(k) for k in fields):
            return ABSTAIN, ["APPROVAL_BINDING_MISMATCH"]
        try:
            expiry=datetime.fromisoformat(approval["expires_at"].replace("Z","+00:00"))
        except (KeyError,TypeError,ValueError):
            return ABSTAIN, ["APPROVAL_EXPIRY_MISSING_OR_INVALID"]
        if expiry.tzinfo is None or expiry<=now:
            return ABSTAIN, ["APPROVAL_EXPIRED_OR_TIMEZONE_INVALID"]
        subjects.append(approval["subject_id"])
    if subjects[0]==subjects[1]:
        return DENY, ["DUAL_APPROVAL_IDENTITY_COLLISION"]
    return ALLOW, []

def _record_decision_event(*, decision: int, status: str, reasons: list[str],
                          decision_id: str, policy_version: str, digest: str | None,
                          actor_ref: str | None, timestamp: str,
                          ledger_append: Callable[[dict[str,Any]],Any] | None) -> tuple[int, str | None, list[str]]:
    """Append a content-free decision event; fail closed if logging is unavailable."""
    event={"decision_id":decision_id,"policy_version":policy_version,"status":status,
           "reason_codes":sorted(set(reasons)),"evidence_manifest_digest":digest,
           "actor_pseudonymous_ref":actor_ref,"timestamp_utc":timestamp}
    if ledger_append is None:
        return ABSTAIN, "ABSTAIN_LOGGER_UNAVAILABLE", sorted(set(reasons+["APPEND_ONLY_LEDGER_UNAVAILABLE"]))
    try:
        ledger_append(event)
        return decision, "APPENDED", sorted(set(reasons))
    except Exception:
        return ABSTAIN, "APPEND_FAILED", sorted(set(reasons+["APPEND_ONLY_LEDGER_WRITE_FAILED"]))

def evaluate_request_controls(request: Any, *, policy_version: str, decision_id: str,
                              actor_ref: str | None = None,
                              ledger_append: Callable[[dict[str,Any]],Any] | None = None,
                              now: datetime | None = None) -> dict[str,Any]:
    """Preflight only. ALLOW means next human gate; execution is ALWAYS false."""
    now=now or datetime.now(timezone.utc)
    timestamp=now.astimezone(timezone.utc).isoformat()
    if not isinstance(request,dict):
        decision,status,reasons=DENY,"DENY",["REQUEST_OBJECT_INVALID"]
        decision,ledger_status,reasons=_record_decision_event(
            decision=decision,status=status,reasons=reasons,decision_id=decision_id,
            policy_version=policy_version,digest=None,actor_ref=actor_ref,
            timestamp=timestamp,ledger_append=ledger_append)
        final_status="ABSTAIN" if decision==ABSTAIN else status
        return {"decision":decision,"status":final_status,"reasons":reasons,
                "execution_authorized":False,"ledger_status":ledger_status}
    reasons=detect_prohibited_data(request)
    if reasons:
        decision,status=DENY,"DENY"
    else:
        ev,er=verify_evidence_manifest(request.get("evidence_manifest"))
        fap,fr=validate_fap_first(request.get("fap"))
        binding=request.get("approval_binding",{})
        approval,ar=validate_dual_approval(request.get("approvals"),binding if isinstance(binding,dict) else {},now)
        manifest_digest=canonical_manifest_digest(request.get("evidence_manifest"))
        binding_digest=binding.get("evidence_digest") if isinstance(binding,dict) else None
        binding_reasons=[] if manifest_digest and binding_digest==manifest_digest else ["APPROVAL_EVIDENCE_MANIFEST_BINDING_MISMATCH"]
        reasons=er+fr+ar+binding_reasons
        decision=DENY if DENY in (ev,fap,approval) else ABSTAIN if ABSTAIN in (ev,fap,approval) or binding_reasons else ALLOW
        status="DENY" if decision==DENY else "ABSTAIN" if decision==ABSTAIN else "CONTROL_PREFLIGHT_PASS_NO_EXECUTION"
    digest=canonical_manifest_digest(request.get("evidence_manifest"))
    result={"decision":decision,"status":status,"reasons":sorted(set(reasons)),"execution_authorized":False}
    if decision in (ABSTAIN,DENY):
        event={"decision_id":decision_id,"policy_version":policy_version,"status":status,
               "reason_codes":sorted(set(reasons)),"evidence_manifest_digest":digest,
               "actor_pseudonymous_ref":actor_ref,"timestamp_utc":timestamp}
        if ledger_append is None:
            result.update(decision=ABSTAIN,status="ABSTAIN",ledger_status="ABSTAIN_LOGGER_UNAVAILABLE")
            result["reasons"]=sorted(set(result["reasons"]+["APPEND_ONLY_LEDGER_UNAVAILABLE"]))
        else:
            try:
                ledger_append(event)
                result["ledger_status"]="APPENDED"
            except Exception:
                result.update(decision=ABSTAIN,status="ABSTAIN",ledger_status="APPEND_FAILED")
                result["reasons"]=sorted(set(result["reasons"]+["APPEND_ONLY_LEDGER_WRITE_FAILED"]))
    return result
