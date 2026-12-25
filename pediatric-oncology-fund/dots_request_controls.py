"""Synthetic-only Dots request-control preflight; never a live intake or payment service.

Identity authentication and durable append-only storage are injected trust boundaries.
The included hash-chain ledger is an in-memory test/reference implementation only.
Never pass real family records or PHI to this module.
"""
from __future__ import annotations
from datetime import datetime, timezone
import hashlib
import json
import re
from typing import Any, Callable

ALLOW, ABSTAIN, DENY = 1, 0, -1
FORBIDDEN_KEYS = {
    "child_name", "patient_name", "date_of_birth", "dob", "ssn",
    "social_security_number", "medical_record_number", "mrn", "diagnosis",
    "medical_record", "clinical_notes", "insurance_member_id", "bank_account",
    "routing_number", "payment_card", "patient_id", "member_id",
}
PHI_PATTERNS = (
    ("SSN_PATTERN_DETECTED", re.compile(r"(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)")),
    ("SSN_COMPACT_PATTERN_DETECTED", re.compile(r"(?<!\d)\d{9}(?!\d)")),
    ("MEDICAL_RECORD_IDENTIFIER_PATTERN_DETECTED", re.compile(r"\b(?:MRN|medical record number)\s*[:#-]?\s*[A-Z0-9-]{5,}\b", re.I)),
    ("DATE_OF_BIRTH_PATTERN_DETECTED", re.compile(r"(?<!\d)(?:19|20)\d{2}[-/]\d{2}[-/]\d{2}(?!\d)")),
    ("FINANCIAL_ACCOUNT_PATTERN_DETECTED", re.compile(r"\b(?:account|routing)\s*(?:number|#)?\s*[:#-]?\s*\d{6,}\b", re.I)),
    ("EMAIL_PATTERN_DETECTED", re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)),
    ("PHONE_PATTERN_DETECTED", re.compile(r"(?<!\d)(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]\d{3}[ .-]\d{4}(?!\d)")),
)
APPROVAL_BINDING_FIELDS = ("payee_id", "amount_minor", "currency", "purpose", "funding_restriction", "evidence_digest")
GENESIS_HASH = "0" * 64

def _walk(value: Any):
    if isinstance(value, dict):
        for key, child in value.items():
            yield str(key), child
            yield from _walk(child)
    elif isinstance(value, (list, tuple)):
        for child in value:
            yield from _walk(child)

def detect_prohibited_data(payload: Any) -> list[str]:
    """Synthetic pattern screening; returns reason codes only, never matched values."""
    reasons = set()
    for key, value in _walk(payload):
        if key.lower() in FORBIDDEN_KEYS:
            reasons.add("PROHIBITED_SENSITIVE_FIELD")
        if isinstance(value, bytes):
            try:
                value = value.decode("utf-8", errors="strict")
            except UnicodeDecodeError:
                reasons.add("UNSCANNABLE_BINARY_CONTENT_DENIED")
                continue
        if isinstance(value, str):
            for code, pattern in PHI_PATTERNS:
                if key.lower() in {"timestamp_utc","expires_at","issued_at"} and code == "DATE_OF_BIRTH_PATTERN_DETECTED":
                    continue
                if pattern.search(value):
                    reasons.add(code)
    return sorted(reasons)

def _canonical_bytes(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=lambda x: {"__type__": type(x).__name__, "repr": repr(x)}).encode("utf-8")

def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def hash_request_only(request: Any) -> str:
    """Return a digest; callers must never persist the serialized input."""
    return sha256_hex(_canonical_bytes(request))

def canonical_manifest_digest(manifest: Any) -> str | None:
    if not isinstance(manifest, list) or not manifest or any(not isinstance(x, dict) for x in manifest):
        return None
    entries = []
    for item in manifest:
        ref, digest = item.get("evidence_ref"), item.get("sha256")
        if not isinstance(ref, str) or not ref or not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest):
            return None
        entries.append({"evidence_ref": ref, "sha256": digest})
    if len({x["evidence_ref"] for x in entries}) != len(entries):
        return None
    entries.sort(key=lambda x: x["evidence_ref"])
    return sha256_hex(_canonical_bytes(entries))

def verify_evidence_manifest(manifest: Any, declared_manifest_sha256: Any = None) -> tuple[int, list[str]]:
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
    canonical = canonical_manifest_digest(manifest)
    if canonical is None:
        return DENY, ["EVIDENCE_MANIFEST_CANONICALIZATION_FAILED"]
    if declared_manifest_sha256 is None:
        return ABSTAIN, ["CANONICAL_MANIFEST_DIGEST_MISSING"]
    if declared_manifest_sha256 != canonical:
        return DENY, ["CANONICAL_MANIFEST_DIGEST_MISMATCH"]
    return ALLOW, []

def validate_fap_first(fap: Any, verified_evidence_refs: set[str] | None = None) -> tuple[int, list[str]]:
    if not isinstance(fap, dict):
        return ABSTAIN, ["HOSPITAL_FAP_SCREENING_EVIDENCE_MISSING"]
    if fap.get("provider_type") != "HOSPITAL" or fap.get("screening_type") != "HOSPITAL_FINANCIAL_ASSISTANCE":
        return ABSTAIN, ["HOSPITAL_FAP_SCREENING_EVIDENCE_MISSING"]
    if fap.get("screening_completed") is not True:
        return ABSTAIN, ["HOSPITAL_FAP_SCREENING_NOT_COMPLETED"]
    status = fap.get("status")
    if status not in {"APPROVED", "DENIED", "NOT_APPLICABLE"}:
        return ABSTAIN, ["HOSPITAL_FAP_OUTCOME_UNRESOLVED"]
    if not (fap.get("evidence_ref") and fap.get("reviewer_id")):
        return ABSTAIN, ["HOSPITAL_FAP_OUTCOME_LACKS_EVIDENCE_OR_REVIEWER"]
    if verified_evidence_refs is None or fap.get("evidence_ref") not in verified_evidence_refs:
        return ABSTAIN, ["HOSPITAL_FAP_EVIDENCE_NOT_IN_VERIFIED_MANIFEST"]
    if status == "NOT_APPLICABLE" and not fap.get("written_reason"):
        return ABSTAIN, ["HOSPITAL_FAP_EXCEPTION_REQUIRES_WRITTEN_REASON"]
    return ALLOW, []

def validate_dual_approval(approvals: Any, binding: dict[str, Any],
                           authenticate_approver: Callable[[dict[str, Any]], bool] | None,
                           now: datetime | None = None) -> tuple[int, list[str]]:
    if not isinstance(approvals, list) or len(approvals) < 2:
        return ABSTAIN, ["TWO_APPROVALS_REQUIRED"]
    if authenticate_approver is None:
        return ABSTAIN, ["APPROVER_IDENTITY_VERIFIER_UNAVAILABLE"]
    now = now or datetime.now(timezone.utc)
    subjects = []
    for approval in approvals[:2]:
        if not isinstance(approval, dict):
            return DENY, ["APPROVAL_ENVELOPE_INVALID"]
        subject = approval.get("subject_id")
        if not isinstance(subject, str) or not subject:
            return ABSTAIN, ["APPROVER_IDENTITY_MISSING"]
        try:
            authenticated = authenticate_approver(approval) is True
        except Exception:
            authenticated = False
        if not authenticated:
            return ABSTAIN, ["APPROVER_IDENTITY_NOT_AUTHENTICATED"]
        if approval.get("role") not in {"sponsor_finance_approver", "sponsor_program_approver"}:
            return DENY, ["APPROVER_ROLE_NOT_AUTHORIZED"]
        if any(approval.get(k) != binding.get(k) for k in APPROVAL_BINDING_FIELDS):
            return ABSTAIN, ["APPROVAL_BINDING_MISMATCH"]
        try:
            expiry = datetime.fromisoformat(approval["expires_at"].replace("Z", "+00:00"))
        except (KeyError, TypeError, ValueError):
            return ABSTAIN, ["APPROVAL_EXPIRY_MISSING_OR_INVALID"]
        if expiry.tzinfo is None or expiry <= now:
            return ABSTAIN, ["APPROVAL_EXPIRED_OR_TIMEZONE_INVALID"]
        subjects.append(subject)
    if subjects[0] == subjects[1]:
        return DENY, ["DUAL_APPROVAL_IDENTITY_COLLISION"]
    return ALLOW, []

class HashChainLedger:
    """In-memory reference ledger; production durability/immutability needs independent controls."""
    def __init__(self):
        self._canonical_events: list[str] = []

    def append(self, event: dict[str, Any]) -> dict[str, Any]:
        safe = dict(event)
        safe.pop("content", None)
        safe.pop("payload", None)
        if detect_prohibited_data(safe):
            raise ValueError("event contains prohibited data")
        previous = self._event_at(-1).get("event_hash", GENESIS_HASH) if self._canonical_events else GENESIS_HASH
        safe["previous_hash"] = previous
        safe["event_hash"] = sha256_hex(_canonical_bytes(safe))
        self._canonical_events.append(_canonical_bytes(safe).decode("utf-8"))
        return dict(safe)

    def _event_at(self, index: int) -> dict[str, Any]:
        return json.loads(self._canonical_events[index])

    @property
    def events(self) -> tuple[dict[str, Any], ...]:
        return tuple(self._event_at(i) for i in range(len(self._canonical_events)))

    def verify_chain(self) -> bool:
        previous = GENESIS_HASH
        for encoded in self._canonical_events:
            event = json.loads(encoded)
            claimed = event.pop("event_hash", None)
            if event.get("previous_hash") != previous:
                return False
            expected = sha256_hex(_canonical_bytes(event | {"event_hash": claimed})) if False else None
            # Hash is over the event fields excluding event_hash, including previous_hash.
            if claimed != sha256_hex(_canonical_bytes(event)):
                return False
            previous = claimed
        return True

def _append_event(ledger_append: Callable[[dict[str, Any]], Any] | None,
                  *, decision_id: str, policy_version: str, status: str,
                  reasons: list[str], payload_sha256: str | None,
                  evidence_manifest_sha256: str | None, actor_ref: str | None,
                  timestamp: str) -> tuple[str, str | None]:
    event = {
        "decision_id": decision_id, "policy_version": policy_version, "status": status,
        "reason_codes": sorted(set(reasons)), "payload_sha256": payload_sha256,
        "evidence_manifest_sha256": evidence_manifest_sha256,
        "actor_pseudonymous_ref": actor_ref, "timestamp_utc": timestamp,
    }
    if ledger_append is None:
        return "ABSTAIN_LOGGER_UNAVAILABLE", None
    try:
        ledger_append(event)
        return "APPENDED", None
    except Exception:
        return "APPEND_FAILED", None

def ingest_request(request: Any, *, policy_version: str, decision_id: str,
                   ledger_append: Callable[[dict[str, Any]], Any] | None,
                   actor_ref: str | None = None, now: datetime | None = None) -> dict[str, Any]:
    """Reject PHI-patterned input before evaluation; emit digest only, never payload."""
    timestamp = (now or datetime.now(timezone.utc)).astimezone(timezone.utc).isoformat()
    payload_digest = hash_request_only(request)
    reasons = detect_prohibited_data(request)
    if not reasons:
        return {"decision": None, "status": "INGESTION_SCREEN_PASSED", "payload_sha256": payload_digest}
    ledger_status, _ = _append_event(
        ledger_append, decision_id=decision_id, policy_version=policy_version,
        status="DENY_PHI_PATTERN", reasons=reasons, payload_sha256=payload_digest,
        evidence_manifest_sha256=None, actor_ref=actor_ref, timestamp=timestamp)
    decision, status = (DENY, "DENY_PHI_PATTERN")
    if ledger_status != "APPENDED":
        decision, status = ABSTAIN, "ABSTAIN_AUDIT_APPEND_FAILED"
    return {"decision": decision, "status": status, "reasons": reasons,
            "payload_sha256": payload_digest, "ledger_status": ledger_status,
            "request": None, "execution_authorized": False}

def evaluate_request_controls(request: Any, *, policy_version: str, decision_id: str,
                              actor_ref: str | None = None,
                              ledger_append: Callable[[dict[str, Any]], Any] | None = None,
                              authenticate_approver: Callable[[dict[str, Any]], bool] | None = None,
                              now: datetime | None = None) -> dict[str, Any]:
    """Synthetic preflight only. Even ALLOW never authorizes execution."""
    now = now or datetime.now(timezone.utc)
    timestamp = now.astimezone(timezone.utc).isoformat()
    payload_digest = hash_request_only(request)
    if not isinstance(request, dict):
        decision, status, reasons = DENY, "DENY", ["REQUEST_OBJECT_INVALID"]
        ledger_status, _ = _append_event(ledger_append, decision_id=decision_id,
            policy_version=policy_version, status=status, reasons=reasons,
            payload_sha256=payload_digest, evidence_manifest_sha256=None,
            actor_ref=actor_ref, timestamp=timestamp)
        if ledger_status != "APPENDED":
            decision, status = ABSTAIN, "ABSTAIN_AUDIT_APPEND_FAILED"
        return {"decision": decision, "status": status, "reasons": reasons,
                "execution_authorized": False, "ledger_status": ledger_status}

    from dots_hardening import validate_request_schema
    schema_ok, schema_reason = validate_request_schema(request)
    if not schema_ok:
        ledger_status, _ = _append_event(ledger_append, decision_id=decision_id,
            policy_version=policy_version, status="DENY_SCHEMA", reasons=[schema_reason],
            payload_sha256=payload_digest, evidence_manifest_sha256=None,
            actor_ref=actor_ref, timestamp=timestamp)
        decision, status = (DENY, "DENY_SCHEMA") if ledger_status == "APPENDED" else (ABSTAIN, "ABSTAIN_AUDIT_APPEND_FAILED")
        return {"decision": decision, "status": status, "reasons": [schema_reason],
                "payload_sha256": payload_digest, "ledger_status": ledger_status,
                "execution_authorized": False}

    phi_reasons = detect_prohibited_data(request)
    if phi_reasons:
        ledger_status, _ = _append_event(ledger_append, decision_id=decision_id,
            policy_version=policy_version, status="DENY_PHI_PATTERN", reasons=phi_reasons,
            payload_sha256=payload_digest, evidence_manifest_sha256=None,
            actor_ref=actor_ref, timestamp=timestamp)
        decision, status = (DENY, "DENY_PHI_PATTERN") if ledger_status == "APPENDED" else (ABSTAIN, "ABSTAIN_AUDIT_APPEND_FAILED")
        return {"decision": decision, "status": status, "reasons": phi_reasons,
                "payload_sha256": payload_digest, "ledger_status": ledger_status,
                "execution_authorized": False}

    manifest = request.get("evidence_manifest")
    manifest_digest = canonical_manifest_digest(manifest)
    evidence, evidence_reasons = verify_evidence_manifest(manifest, request.get("evidence_manifest_sha256"))
    verified_refs = {item["evidence_ref"] for item in manifest if isinstance(item, dict) and isinstance(item.get("evidence_ref"), str)} if evidence == ALLOW else set()
    fap, fap_reasons = validate_fap_first(request.get("fap"), verified_refs)
    binding = request.get("approval_binding", {})
    if not isinstance(binding, dict):
        binding = {}
    if evidence == ALLOW and binding.get("evidence_digest") != manifest_digest:
        approval, approval_reasons = ABSTAIN, ["APPROVAL_EVIDENCE_DIGEST_MISMATCH"]
    else:
        approval, approval_reasons = validate_dual_approval(
            request.get("approvals"), binding, authenticate_approver, now)
    reasons = evidence_reasons + fap_reasons + approval_reasons
    decision = DENY if DENY in (evidence, fap, approval) else ABSTAIN if ABSTAIN in (evidence, fap, approval) else ALLOW
    status = "DENY" if decision == DENY else "ABSTAIN" if decision == ABSTAIN else "CONTROL_PREFLIGHT_PASS_NO_EXECUTION"
    ledger_status = "NOT_REQUIRED"
    if decision != ALLOW:
        ledger_status, _ = _append_event(ledger_append, decision_id=decision_id,
            policy_version=policy_version, status=status, reasons=reasons,
            payload_sha256=payload_digest, evidence_manifest_sha256=manifest_digest,
            actor_ref=actor_ref, timestamp=timestamp)
        if ledger_status != "APPENDED":
            decision, status = ABSTAIN, "ABSTAIN_AUDIT_APPEND_FAILED"
            reasons = sorted(set(reasons + ["APPEND_ONLY_LEDGER_WRITE_FAILED"]))
    return {"decision": decision, "status": status, "reasons": sorted(set(reasons)),
            "execution_authorized": False, "ledger_status": ledger_status,
            "payload_sha256": payload_digest, "evidence_manifest_sha256": manifest_digest}
