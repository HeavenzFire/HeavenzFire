"""Fail-closed protection primitives for HeavenzFire.

Dependency-free primitives for tamper-evident records, completeness checks,
cookie-free response policy, and fail-closed age eligibility. This is a library
boundary, not a web server or identity-verification service.
"""
from __future__ import annotations
import hashlib
import json
from dataclasses import dataclass
from typing import Any, Iterable, Mapping

DOMAIN = b"heavenzfire.protection.record.v1\x00"

def canonical_json(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False, allow_nan=False).encode("utf-8")

def _digest(payload: Mapping[str, Any]) -> str:
    return hashlib.sha256(DOMAIN + canonical_json(payload)).hexdigest()

@dataclass(frozen=True)
class Verification:
    ok: bool
    code: str
    index: int | None = None
    verified_records: int = 0

def seal_record(sequence: int, previous_hash: str | None,
                record: Mapping[str, Any]) -> dict[str, Any]:
    if not isinstance(sequence, int) or isinstance(sequence, bool) or sequence < 1:
        raise ValueError("sequence_invalid")
    if previous_hash is not None and (
        not isinstance(previous_hash, str) or len(previous_hash) != 64
        or any(c not in "0123456789abcdef" for c in previous_hash)
    ):
        raise ValueError("previous_hash_invalid")
    if not isinstance(record, Mapping):
        raise TypeError("record_must_be_mapping")
    body = {"sequence": sequence, "previous_hash": previous_hash,
            "record": dict(record)}
    return {**body, "hash": _digest(body)}

def verify_chain(records: Iterable[Mapping[str, Any]]) -> Verification:
    """Verify order, links, shape and digests; never report partial success."""
    try:
        items = list(records)
        previous = None
        for i, item in enumerate(items):
            if not isinstance(item, Mapping):
                return Verification(False, "record_shape_invalid", i, i)
            if set(item) != {"sequence", "previous_hash", "record", "hash"}:
                return Verification(False, "record_fields_invalid", i, i)
            body = {k: item[k] for k in ("sequence", "previous_hash", "record")}
            if (not isinstance(item["sequence"], int) or isinstance(item["sequence"], bool) or item["sequence"] != i + 1):
                return Verification(False, "sequence_gap_or_reorder", i, i)
            if item["previous_hash"] != previous:
                return Verification(False, "chain_link_mismatch", i, i)
            if not isinstance(item["record"], Mapping):
                return Verification(False, "record_shape_invalid", i, i)
            if not isinstance(item["hash"], str) or item["hash"] != _digest(body):
                return Verification(False, "digest_mismatch", i, i)
            previous = item["hash"]
        return Verification(True, "verified", None, len(items))
    except (TypeError, ValueError, UnicodeError):
        return Verification(False, "canonicalization_failed", None, 0)

def detect_omissions(records: Iterable[Mapping[str, Any]],
                     expected_sequences: Iterable[int],
                     required_fields: Iterable[str] = ()) -> Verification:
    """Detect missing/reordered sequence numbers and absent/empty fields."""
    try:
        items, expected = list(records), list(expected_sequences)
        if any(not isinstance(n, int) or isinstance(n, bool) or n < 1 for n in expected):
            return Verification(False, "expected_sequence_invalid")
        observed = [r.get("sequence") if isinstance(r, Mapping) else None for r in items]
        if any(not isinstance(n, int) or isinstance(n, bool) for n in observed) or observed != expected:
            return Verification(False, "omission_or_order_mismatch")
        required = tuple(required_fields)
        for i, item in enumerate(items):
            record = item.get("record") if isinstance(item, Mapping) else None
            if not isinstance(record, Mapping) or any(
                field not in record or record[field] is None or record[field] == ""
                for field in required
            ):
                return Verification(False, "required_field_omitted", i, i)
        return Verification(True, "complete", None, len(items))
    except (TypeError, ValueError):
        return Verification(False, "completeness_check_failed")

# Apply these to every response path. This constant does not configure a server.
COOKIELESS_HEADERS = {
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'self'; connect-src 'self'; "
        "img-src 'self' data:; style-src 'self'; script-src 'self'; "
        "object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Cross-Origin-Resource-Policy": "same-origin",
}

def validate_cookie_free_headers(headers: Mapping[str, str]) -> Verification:
    lowered = {str(k).lower(): str(v) for k, v in headers.items()}
    if {"set-cookie", "cookie"}.intersection(lowered):
        return Verification(False, "cookie_header_present")
    if lowered.get("cache-control") != "no-store":
        return Verification(False, "cache_policy_missing")
    return Verification(True, "cookie_free_headers")

def age_gate(*, age_threshold: int, age_over_threshold: bool | None,
             evidence_id: str | None, verified: bool) -> Verification:
    """Require an authenticated upstream age assertion; missing data denies.

    Caller must authenticate the verifier and keep evidence_id non-identifying.
    """
    if not isinstance(age_threshold, int) or isinstance(age_threshold, bool) or age_threshold < 1:
        return Verification(False, "policy_invalid")
    if verified is not True or age_over_threshold is not True:
        return Verification(False, "age_unverified_or_under_threshold")
    if not isinstance(evidence_id, str) or not evidence_id.strip():
        return Verification(False, "age_evidence_missing")
    return Verification(True, "age_gate_passed")
