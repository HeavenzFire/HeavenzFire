"""Deterministic, offline-only validation and scoring for W3-10.

No HTTP clients, Instagram SDKs, credential handling, or account actions exist here.
"""
from __future__ import annotations

import hashlib
import json
from typing import Any, Mapping

SCORE_WEIGHTS = {
    "profile_completeness": 15,
    "content_strategy": 15,
    "visual_identity": 15,
    "performance_measurement": 15,
    "publishing_discipline": 10,
    "authenticity_originality": 10,
    "safety_privacy": 15,
    "oasis_ledger_integration": 5,
}
CRITICAL_FINDINGS = {
    "credential_exposure", "unauthorized_access", "unresolved_impersonation",
    "misleading_ai_identity", "purchased_or_automated_engagement",
    "missing_essential_asset_rights", "critical_privacy_exposure",
}
FORBIDDEN_KEY_FRAGMENTS = (
    "password", "passwd", "token", "cookie", "secret",
    "authorization", "recovery_code", "private_key",
)


class AuditInputError(ValueError):
    """Raised when an audit input is invalid or unsafe."""


def _count(value: int, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise AuditInputError(f"{name} must be a non-negative integer")
    return value


def calculate_rate(numerator: int, denominator: int) -> float:
    """Return percentage rate; reject absent/zero denominators."""
    n = _count(numerator, "numerator")
    d = _count(denominator, "denominator")
    if d == 0:
        raise AuditInputError("denominator must be greater than zero")
    return round((n / d) * 100.0, 6)


def calculate_net_growth_rate(new_follows: int, unfollows: int, starting_followers: int) -> float:
    new = _count(new_follows, "new_follows")
    lost = _count(unfollows, "unfollows")
    start = _count(starting_followers, "starting_followers")
    if start == 0:
        raise AuditInputError("starting_followers must be greater than zero")
    return round(((new - lost) / start) * 100.0, 6)


def score_audit(scores: Mapping[str, int]) -> dict[str, Any]:
    """Validate category scores and return a deterministic weighted total."""
    if set(scores) != set(SCORE_WEIGHTS):
        missing = sorted(set(SCORE_WEIGHTS) - set(scores))
        extra = sorted(set(scores) - set(SCORE_WEIGHTS))
        raise AuditInputError(f"score categories mismatch; missing={missing}, extra={extra}")
    normalized: dict[str, int] = {}
    for key, maximum in SCORE_WEIGHTS.items():
        value = scores[key]
        if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= maximum:
            raise AuditInputError(f"{key} must be an integer from 0 to {maximum}")
        normalized[key] = value
    return {"score": sum(normalized.values()), "maximum_score": 100, "categories": normalized}


def approval_blockers(findings: list[str]) -> list[str]:
    """Return sorted critical blockers; unknown findings remain reviewable."""
    if not isinstance(findings, list) or any(not isinstance(item, str) for item in findings):
        raise AuditInputError("findings must be a list of strings")
    return sorted(set(findings) & CRITICAL_FINDINGS)


def _reject_sensitive_keys(value: Any, path: str = "$") -> None:
    if isinstance(value, dict):
        for key, child in value.items():
            normalized = str(key).lower().replace("-", "_")
            if any(fragment in normalized for fragment in FORBIDDEN_KEY_FRAGMENTS):
                raise AuditInputError(f"prohibited sensitive field at {path}.{key}")
            _reject_sensitive_keys(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            _reject_sensitive_keys(child, f"{path}[{index}]")


def validate_evidence_manifest(manifest: Mapping[str, Any]) -> None:
    """Validate evidence inventory metadata without accepting secret-bearing fields."""
    if not isinstance(manifest, Mapping):
        raise AuditInputError("manifest must be an object")
    _reject_sensitive_keys(dict(manifest))
    required = {"manifest_id", "worker_id", "created_at", "items"}
    missing = required - set(manifest)
    if missing:
        raise AuditInputError(f"manifest missing fields: {sorted(missing)}")
    if manifest["worker_id"] != "W3-10":
        raise AuditInputError("worker_id must be W3-10")
    if not isinstance(manifest["items"], list):
        raise AuditInputError("items must be a list")
    seen: set[str] = set()
    for item in manifest["items"]:
        if not isinstance(item, dict):
            raise AuditInputError("each evidence item must be an object")
        item_required = {"evidence_id", "source_type", "collected_at", "sha256", "verification_status"}
        if item_required - set(item):
            raise AuditInputError("evidence item missing required fields")
        evidence_id = item["evidence_id"]
        if not isinstance(evidence_id, str) or not evidence_id.strip() or evidence_id in seen:
            raise AuditInputError("evidence IDs must be non-empty and unique")
        seen.add(evidence_id)
        digest = item["sha256"]
        if not isinstance(digest, str) or len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
            raise AuditInputError("sha256 must be 64 lowercase hexadecimal characters")
        if item["verification_status"] not in {"verified", "unverified", "rejected"}:
            raise AuditInputError("invalid verification_status")


def canonical_event_hash(event: Mapping[str, Any]) -> str:
    """SHA-256 of canonical JSON after omitting integrity.event_hash."""
    payload = json.loads(json.dumps(event))
    integrity = payload.get("integrity")
    if not isinstance(integrity, dict):
        raise AuditInputError("integrity must be an object")
    integrity.pop("event_hash", None)
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def validate_event(event: Mapping[str, Any]) -> None:
    """Validate W3-10 audit event envelope and evidence accounting."""
    if not isinstance(event, Mapping):
        raise AuditInputError("event must be an object")
    _reject_sensitive_keys(dict(event))
    required = {
        "event_type", "schema_version", "event_id", "occurred_at",
        "worker", "subject", "audit", "evidence", "approval", "integrity",
    }
    missing = required - set(event)
    if missing:
        raise AuditInputError(f"event missing fields: {sorted(missing)}")
    if event["event_type"] != "instagram.audit.completed":
        raise AuditInputError("unsupported event_type")
    if event["schema_version"] != "1.0.0":
        raise AuditInputError("unsupported schema_version")
    if not isinstance(event["worker"], dict) or event["worker"].get("id") != "W3-10":
        raise AuditInputError("worker.id must be W3-10")
    if event["worker"].get("scale") not in {"quantum", "nano", "micro", "cell", "macro"}:
        raise AuditInputError("invalid worker.scale")
    subject = event["subject"]
    if not isinstance(subject, dict) or subject.get("platform") != "instagram":
        raise AuditInputError("subject.platform must be instagram")
    if subject.get("identity") not in {"zach", "sophia", "shared"}:
        raise AuditInputError("invalid subject.identity")
    audit = event["audit"]
    if not isinstance(audit, dict):
        raise AuditInputError("audit must be an object")
    score = audit.get("score")
    if isinstance(score, bool) or not isinstance(score, int) or not 0 <= score <= 100:
        raise AuditInputError("audit.score must be between 0 and 100")
    evidence = event["evidence"]
    if not isinstance(evidence, dict):
        raise AuditInputError("evidence must be an object")
    counts = [_count(evidence.get(k), k) for k in ("source_count", "verified_count", "unverified_count")]
    if counts[1] + counts[2] > counts[0]:
        raise AuditInputError("verified and unverified counts exceed source_count")
    if not isinstance(event["integrity"], dict):
        raise AuditInputError("integrity must be an object")
