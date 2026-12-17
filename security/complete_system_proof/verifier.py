"""Independent read-only verification; does not import the gate implementation."""
from __future__ import annotations
import hashlib
import json
import math
from pathlib import Path
from typing import Any


def _canonical(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False, allow_nan=False).encode("utf-8")


def verify_payload_digest(payload: Any, expected_sha256: str) -> bool:
    try:
        if not isinstance(expected_sha256, str) or len(expected_sha256) != 64:
            return False
        return hashlib.sha256(_canonical(payload)).hexdigest() == expected_sha256
    except (TypeError, ValueError, OverflowError):
        return False


def verify_ledger(path: str | Path) -> dict[str, Any]:
    """Recompute chain hashes and decision semantics; never repair."""
    try:
        lines = Path(path).read_bytes().splitlines()
    except FileNotFoundError:
        return {"valid": True, "records": 0, "head": "0" * 64, "reason": "empty"}
    except OSError:
        return {"valid": False, "records": 0, "head": None, "reason": "unreadable"}
    previous = "0" * 64
    count = 0
    seen_nonces = set()
    last_evidence_sequence = 0
    for number, raw in enumerate(lines, start=1):
        try:
            item = json.loads(raw.decode("utf-8"))
            if not isinstance(item, dict) or set(item) != {
                "sequence", "previous_hash", "event", "record_hash"
            }:
                raise ValueError("invalid_envelope")
            if type(item["sequence"]) is not int or item["sequence"] != number:
                raise ValueError("invalid_sequence")
            if item["previous_hash"] != previous:
                raise ValueError("previous_hash_mismatch")
            event = item["event"]
            if not isinstance(event, dict) or event.get("kind") != "authorization_decision":
                raise ValueError("invalid_event_kind")
            decision = event.get("decision")
            if type(decision) is not int or decision not in (-1, 0, 1):
                raise ValueError("invalid_ternary_decision")
            reason = event.get("reason")
            if not isinstance(reason, str) or not reason:
                raise ValueError("missing_decision_reason")
            nonce = event.get("nonce")
            if nonce is not None:
                if not isinstance(nonce, str) or not nonce or nonce in seen_nonces:
                    raise ValueError("invalid_or_duplicate_nonce")
                seen_nonces.add(nonce)
            evidence_sequence = event.get("evidence_sequence")
            if evidence_sequence is not None:
                if type(evidence_sequence) is not int or evidence_sequence <= last_evidence_sequence:
                    raise ValueError("invalid_or_replayed_evidence_sequence")
                last_evidence_sequence = evidence_sequence
            if decision == 1:
                required = ("subject", "action", "nonce", "evidence_sha256", "attestation_ref")
                if any(not isinstance(event.get(key), str) or not event[key] for key in required):
                    raise ValueError("allow_missing_provenance")
                digest = event["evidence_sha256"]
                if len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
                    raise ValueError("allow_invalid_evidence_hash")
                if type(evidence_sequence) is not int:
                    raise ValueError("allow_missing_sequence")
                if reason != "verified_attestation_and_fresh_evidence":
                    raise ValueError("allow_reason_mismatch")
                decided_at = event.get("decided_at")
                if type(decided_at) not in (int, float) or not math.isfinite(decided_at):
                    raise ValueError("allow_missing_decision_time")
            body = {"sequence": item["sequence"], "previous_hash": item["previous_hash"],
                    "event": event}
            expected = hashlib.sha256(_canonical(body)).hexdigest()
            if item["record_hash"] != expected:
                raise ValueError("record_hash_mismatch")
            previous = expected
            count += 1
        except (UnicodeDecodeError, json.JSONDecodeError, TypeError,
                ValueError, KeyError, OverflowError) as exc:
            return {"valid": False, "records": count, "head": previous,
                    "reason": f"record_{number}:{type(exc).__name__}:{exc}"}
    return {"valid": True, "records": count, "head": previous, "reason": "verified"}
