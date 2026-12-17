"""Ternary authorization gate with durable replay checks and hash-chained decisions."""
from __future__ import annotations
import hashlib
import json
import math
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout
from dataclasses import dataclass
from enum import IntEnum
from pathlib import Path
from typing import Any, Callable
from .verifier import verify_ledger, verify_payload_digest


class Decision(IntEnum):
    DENY = -1
    ABSTAIN = 0
    ALLOW = 1


@dataclass(frozen=True)
class Evidence:
    schema_version: str
    subject: str
    action: str
    payload: Any
    payload_sha256: str
    nonce: str
    sequence: int
    issued_at: float
    expires_at: float
    attestation_ref: str
    verified_violation: bool = False
    conflict: bool = False
    verified_policy_denial: bool = False


@dataclass(frozen=True)
class DecisionRecord:
    decision: Decision
    reason: str
    evidence_sha256: str | None = None
    ledger_head: str | None = None


AttestationVerifier = Callable[[Evidence], bool]


def _canonical(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False, allow_nan=False).encode("utf-8")


class _DecisionLedger:
    def __init__(self, path: str | Path):
        self.path = Path(path)
        check = verify_ledger(self.path)
        if not check["valid"]:
            raise ValueError("ledger_integrity_failure:" + str(check["reason"]))
        self.records = self._read()
        self.nonces = {r["event"]["nonce"] for r in self.records
                       if isinstance(r.get("event"), dict)
                       and isinstance(r["event"].get("nonce"), str)}
        self.last_sequence = max(
            (r["event"].get("evidence_sequence", 0) for r in self.records),
            default=0)
        self.head = check["head"]

    def _read(self):
        if not self.path.exists():
            return []
        return [json.loads(line.decode("utf-8"))
                for line in self.path.read_bytes().splitlines()]

    def append(self, event: dict[str, Any]) -> str:
        seq = len(self.records) + 1
        body = {"sequence": seq, "previous_hash": self.head, "event": event}
        digest = hashlib.sha256(_canonical(body)).hexdigest()
        envelope = {**body, "record_hash": digest}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        prior_size = self.path.stat().st_size if self.path.exists() else 0
        fd = os.open(self.path, os.O_CREAT | os.O_APPEND | os.O_WRONLY, 0o600)
        try:
            view = memoryview(_canonical(envelope) + b"\n")
            while view:
                written = os.write(fd, view)
                if written <= 0:
                    raise OSError("short decision-ledger write")
                view = view[written:]
            os.fsync(fd)
        except Exception:
            # A failed durability operation must not leave an apparent committed ALLOW.
            try:
                os.ftruncate(fd, prior_size)
                os.fsync(fd)
            except Exception:
                pass
            raise
        finally:
            os.close(fd)
        self.records.append(envelope)
        self.head = digest
        if isinstance(event.get("nonce"), str):
            self.nonces.add(event["nonce"])
        if type(event.get("evidence_sequence")) is int:
            self.last_sequence = max(self.last_sequence, event["evidence_sequence"])
        return digest


class Gate:
    """A decision boundary; the caller must enforce it before every side effect.

    The injected attestation verifier must independently authenticate the
    issuer and bind its signature to every evidence field. No default verifier
    exists. The verifier call is bounded by a timeout; hard isolation of a
    hostile verifier process remains the integrator's responsibility.
    """

    def __init__(self, ledger_path: str | Path,
                 attestation_verifier: AttestationVerifier | None = None,
                 clock: Callable[[], float] = time.time,
                 max_age_seconds: float = 60.0,
                 attestation_timeout_seconds: float = 2.0):
        self._lock = threading.RLock()
        self._ledger_path = Path(ledger_path)
        self._attestor = attestation_verifier
        self._clock = clock
        self._max_age = max_age_seconds
        self._attestation_timeout = max(0.001, float(attestation_timeout_seconds))

    def evaluate(self, evidence: Any, expected_subject: str,
                 expected_action: str) -> DecisionRecord:
        with self._lock:
            result = self._evaluate_locked(evidence, expected_subject, expected_action)
            # Persist terminal non-ALLOW outcomes when an identity can be bound.
            # A later retry cannot upgrade the same nonce to ALLOW.
            if (result.decision is not Decision.ALLOW
                    and isinstance(evidence, Evidence)
                    and isinstance(evidence.nonce, str) and evidence.nonce
                    and type(evidence.sequence) is int and evidence.sequence > 0
                    and result.reason not in ("replay_detected", "ledger_integrity_failure")):
                try:
                    ledger = _DecisionLedger(self._ledger_path)
                    if evidence.nonce not in ledger.nonces:
                        ledger.append({
                            "kind": "authorization_decision",
                            "decision": int(result.decision),
                            "reason": result.reason,
                            "subject": evidence.subject if isinstance(evidence.subject, str) else None,
                            "action": evidence.action if isinstance(evidence.action, str) else None,
                            "nonce": evidence.nonce,
                            "evidence_sequence": evidence.sequence,
                            "evidence_sha256": evidence.payload_sha256 if isinstance(evidence.payload_sha256, str) else None,
                            "decided_at": float(self._clock()),
                        })
                except Exception:
                    pass
            return result

    def _evaluate_locked(self, evidence: Any, expected_subject: str,
                         expected_action: str) -> DecisionRecord:
        try:
            check = verify_ledger(self._ledger_path)
            if not check["valid"]:
                return DecisionRecord(Decision.DENY, "ledger_integrity_failure",
                                      ledger_head=check.get("head"))
            ledger = _DecisionLedger(self._ledger_path)
            if not isinstance(evidence, Evidence):
                return DecisionRecord(Decision.ABSTAIN, "malformed_evidence",
                                      ledger_head=ledger.head)
            if (type(evidence.verified_violation) is not bool or type(evidence.conflict) is not bool
                    or type(evidence.verified_policy_denial) is not bool):
                return DecisionRecord(Decision.ABSTAIN, "malformed_truth_flags",
                                      ledger_head=ledger.head)
            if evidence.verified_violation is True:
                return DecisionRecord(Decision.DENY, "verified_violation",
                                      ledger_head=ledger.head)
            if evidence.verified_policy_denial is True:
                return DecisionRecord(Decision.DENY, "verified_policy_denial",
                                      ledger_head=ledger.head)
            if evidence.conflict is True:
                return DecisionRecord(Decision.ABSTAIN, "conflicting_evidence",
                                      ledger_head=ledger.head)
            if evidence.schema_version != "1.0":
                return DecisionRecord(Decision.ABSTAIN, "schema_version_mismatch",
                                      ledger_head=ledger.head)
            required = (evidence.subject, evidence.action, evidence.nonce,
                        evidence.attestation_ref)
            if any(not isinstance(v, str) or not v for v in required):
                return DecisionRecord(Decision.ABSTAIN, "missing_required_evidence",
                                      ledger_head=ledger.head)
            if (type(evidence.sequence) is not int or evidence.sequence < 1
                    or type(evidence.issued_at) not in (int, float)
                    or type(evidence.expires_at) not in (int, float)
                    or not math.isfinite(evidence.issued_at)
                    or not math.isfinite(evidence.expires_at)):
                return DecisionRecord(Decision.ABSTAIN, "malformed_freshness_fields",
                                      ledger_head=ledger.head)
            if evidence.nonce in ledger.nonces or evidence.sequence <= ledger.last_sequence:
                return DecisionRecord(Decision.DENY, "replay_detected",
                                      ledger_head=ledger.head)
            if evidence.sequence != ledger.last_sequence + 1:
                return DecisionRecord(Decision.ABSTAIN, "sequence_gap",
                                      ledger_head=ledger.head)
            now = float(self._clock())
            if (not math.isfinite(now) or evidence.issued_at > now
                    or evidence.expires_at <= now
                    or evidence.expires_at < evidence.issued_at
                    or now - evidence.issued_at > self._max_age):
                return DecisionRecord(Decision.ABSTAIN, "stale_or_future_evidence",
                                      ledger_head=ledger.head)
            if (evidence.subject != expected_subject
                    or evidence.action != expected_action):
                return DecisionRecord(Decision.ABSTAIN, "request_evidence_conflict",
                                      ledger_head=ledger.head)
            if not verify_payload_digest(evidence.payload, evidence.payload_sha256):
                return DecisionRecord(Decision.DENY, "payload_hash_mismatch",
                                      ledger_head=ledger.head)
            if self._attestor is None:
                return DecisionRecord(Decision.ABSTAIN, "attestation_verifier_unavailable",
                                      ledger_head=ledger.head)
            executor = ThreadPoolExecutor(max_workers=1)
            future = executor.submit(self._attestor, evidence)
            try:
                authenticated = future.result(timeout=self._attestation_timeout)
            except FutureTimeout:
                future.cancel()
                return DecisionRecord(Decision.ABSTAIN, "attestation_verifier_timeout",
                                      ledger_head=ledger.head)
            except Exception:
                return DecisionRecord(Decision.ABSTAIN, "attestation_verifier_error",
                                      ledger_head=ledger.head)
            finally:
                executor.shutdown(wait=False, cancel_futures=True)
            if authenticated is not True:
                return DecisionRecord(Decision.ABSTAIN, "attestation_unverified",
                                      ledger_head=ledger.head)
            if not verify_payload_digest(evidence.payload, evidence.payload_sha256):
                return DecisionRecord(Decision.DENY, "payload_changed_during_verification",
                                      ledger_head=ledger.head)
            event = {
                "kind": "authorization_decision",
                "decision": int(Decision.ALLOW),
                "reason": "verified_attestation_and_fresh_evidence",
                "subject": evidence.subject, "action": evidence.action,
                "nonce": evidence.nonce, "evidence_sequence": evidence.sequence,
                "evidence_sha256": evidence.payload_sha256,
                "attestation_ref": evidence.attestation_ref, "decided_at": now,
            }
            try:
                head = ledger.append(event)
            except Exception:
                return DecisionRecord(Decision.ABSTAIN, "decision_ledger_unavailable",
                                      evidence.payload_sha256, ledger.head)
            return DecisionRecord(Decision.ALLOW, "verified_positive_proof",
                                  evidence.payload_sha256, head)
        except Exception:
            return DecisionRecord(Decision.ABSTAIN, "internal_error_fail_closed")
