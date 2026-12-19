"""Local-first, synthetic-data-safe beneficiary protection ledger.

Stores opaque HMAC deduplication tokens and non-identifying service metadata only.
This is a reference implementation, not a production case system.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

WORKSTREAMS = {
    "missing_children", "pediatric_support", "digital_independence",
    "sophia_integration", "oasis_ecosystem",
}
ELIGIBILITY = {"unknown", "pending", "verified", "ineligible"}
CONSENT = {"not_obtained", "active", "withdrawn"}
COVERAGE = {"unknown", "inactive", "active"}
OUTCOME = {"unknown", "pending", "verified"}
BENEFICIARY_KIND = {"direct", "indirect"}
TOKEN_RE = re.compile(r"^[0-9a-f]{64}$")
OPAQUE_REF_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
GENESIS = "0" * 64
UPDATABLE = {"eligibility", "consent", "consent_ref", "coverage", "outcome", "service_ref", "evidence_ref"}

SCHEMA = """
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS beneficiaries (
    beneficiary_id TEXT PRIMARY KEY,
    dedupe_token TEXT NOT NULL,
    workstream TEXT NOT NULL CHECK(workstream IN
      ('missing_children','pediatric_support','digital_independence','sophia_integration','oasis_ecosystem')),
    beneficiary_kind TEXT NOT NULL CHECK(beneficiary_kind IN ('direct','indirect')),
    eligibility TEXT NOT NULL CHECK(eligibility IN ('unknown','pending','verified','ineligible')),
    consent TEXT NOT NULL CHECK(consent IN ('not_obtained','active','withdrawn')),
    consent_ref TEXT,
    coverage TEXT NOT NULL CHECK(coverage IN ('unknown','inactive','active')),
    outcome TEXT NOT NULL CHECK(outcome IN ('unknown','pending','verified')),
    service_ref TEXT,
    evidence_ref TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(dedupe_token, workstream)
);
CREATE INDEX IF NOT EXISTS idx_beneficiaries_workstream
    ON beneficiaries(workstream);
CREATE TABLE IF NOT EXISTS audit_events (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    previous_hash TEXT NOT NULL,
    event_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
);
"""

class LedgerError(ValueError):
    """Base class for rejected ledger operations."""

class DuplicateBeneficiary(LedgerError):
    """The same opaque subject token already exists in this workstream."""

def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")

def make_dedupe_token(secret: bytes, identity_material: bytes) -> str:
    """Create a stable HMAC token inside a trusted local boundary.

    Identity material must never be logged, persisted, or sent to this ledger.
    The secret must be supplied from owner-controlled local secret storage and
    must not be stored in this database or source control.
    """
    if not isinstance(secret, bytes) or len(secret) < 32:
        raise LedgerError("deduplication secret must contain at least 32 bytes")
    if not isinstance(identity_material, bytes) or not identity_material:
        raise LedgerError("identity material must be non-empty bytes")
    return hmac.new(
        secret, b"heavenzfire-beneficiary-v1\0" + identity_material, hashlib.sha256
    ).hexdigest()

def _canonical(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)

def _opaque_ref(value: str | None, field: str) -> str | None:
    if value is None:
        return None
    prefixes = {"consent_ref": "consent.", "service_ref": "svc.", "evidence_ref": "ev."}
    prefix = prefixes.get(field)
    if (not isinstance(value, str) or not OPAQUE_REF_RE.fullmatch(value)
            or prefix is None or not value.startswith(prefix) or len(value) <= len(prefix)):
        raise LedgerError(f"{field} must use its required opaque reference prefix")
    return value

class ProtectionLedger:
    """SQLite-backed local ledger with append-only hash-chained audit events."""

    def __init__(self, database_path: str | Path):
        self.database_path = Path(database_path)
        self.database_path.parent.mkdir(parents=True, exist_ok=True)
        with self._session() as connection:
            connection.executescript(SCHEMA)
        if os.name != "nt":
            os.chmod(self.database_path, 0o600)

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.database_path, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA synchronous = FULL")
        return connection

    @contextmanager
    def _session(self):
        connection = self._connect()
        try:
            yield connection
        finally:
            connection.close()

    @staticmethod
    def _append_event(
        connection: sqlite3.Connection,
        event_type: str,
        subject_id: str,
        payload: dict[str, Any],
    ) -> None:
        previous = connection.execute(
            "SELECT event_hash FROM audit_events ORDER BY sequence DESC LIMIT 1"
        ).fetchone()
        previous_hash = previous["event_hash"] if previous else GENESIS
        created_at = utc_now()
        payload_json = _canonical(payload)
        event = {
            "event_type": event_type,
            "subject_id": subject_id,
            "payload_json": payload_json,
            "previous_hash": previous_hash,
            "created_at": created_at,
        }
        event_hash = hashlib.sha256(_canonical(event).encode("utf-8")).hexdigest()
        connection.execute(
            """INSERT INTO audit_events
               (event_type,subject_id,payload_json,previous_hash,event_hash,created_at)
               VALUES (?,?,?,?,?,?)""",
            (event_type, subject_id, payload_json, previous_hash, event_hash, created_at),
        )

    def register(
        self,
        *,
        dedupe_token: str,
        workstream: str,
        beneficiary_kind: str,
        eligibility: str = "unknown",
        consent: str = "not_obtained",
        consent_ref: str | None = None,
        coverage: str = "unknown",
        outcome: str = "unknown",
        service_ref: str | None = None,
        evidence_ref: str | None = None,
    ) -> str:
        """Register a non-identifying record; never accepts raw identity data."""
        if not isinstance(dedupe_token, str) or not TOKEN_RE.fullmatch(dedupe_token):
            raise LedgerError("dedupe_token must be a 64-character lowercase HMAC-SHA256 token")
        checks = (
            ("workstream", workstream, WORKSTREAMS),
            ("beneficiary_kind", beneficiary_kind, BENEFICIARY_KIND),
            ("eligibility", eligibility, ELIGIBILITY),
            ("consent", consent, CONSENT),
            ("coverage", coverage, COVERAGE),
            ("outcome", outcome, OUTCOME),
        )
        for name, value, allowed in checks:
            if value not in allowed:
                raise LedgerError(f"invalid {name}: {value!r}")
        consent_ref = _opaque_ref(consent_ref, "consent_ref")
        service_ref = _opaque_ref(service_ref, "service_ref")
        evidence_ref = _opaque_ref(evidence_ref, "evidence_ref")
        if consent in {"active", "withdrawn"} and consent_ref is None:
            raise LedgerError("active or withdrawn consent requires a consent evidence reference")
        beneficiary_id = secrets.token_hex(16)
        now = utc_now()
        payload = {
            "workstream": workstream, "beneficiary_kind": beneficiary_kind,
            "eligibility": eligibility, "consent": consent, "consent_ref": consent_ref,
            "coverage": coverage,
            "outcome": outcome, "service_ref": service_ref, "evidence_ref": evidence_ref,
        }
        with self._session() as connection:
            try:
                connection.execute("BEGIN IMMEDIATE")
                connection.execute(
                    """INSERT INTO beneficiaries
                    (beneficiary_id,dedupe_token,workstream,beneficiary_kind,eligibility,
                     consent,consent_ref,coverage,outcome,service_ref,evidence_ref,created_at,updated_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (beneficiary_id,dedupe_token,workstream,beneficiary_kind,eligibility,
                     consent,consent_ref,coverage,outcome,service_ref,evidence_ref,now,now),
                )
                self._append_event(connection, "beneficiary_registered", beneficiary_id, payload)
                connection.commit()
            except sqlite3.IntegrityError as exc:
                connection.rollback()
                raise DuplicateBeneficiary("duplicate opaque subject token in this workstream") from exc
            except Exception:
                connection.rollback()
                raise
        return beneficiary_id

    def update(self, beneficiary_id: str, **changes: Any) -> None:
        """Update approved status fields and append the change in one transaction."""
        if not changes or set(changes) - UPDATABLE:
            raise LedgerError("updates may contain only approved status/reference fields")
        validators = {
            "eligibility": ELIGIBILITY, "consent": CONSENT,
            "coverage": COVERAGE, "outcome": OUTCOME,
        }
        clean: dict[str, Any] = {}
        if changes.get("consent") in {"active", "withdrawn"} and not changes.get("consent_ref"):
            raise LedgerError("consent activation or withdrawal requires a new consent evidence reference")
        for key, value in changes.items():
            if key in validators and value not in validators[key]:
                raise LedgerError(f"invalid {key}: {value!r}")
            if key in {"service_ref", "evidence_ref"}:
                value = _opaque_ref(value, key)
            clean[key] = value
        with self._session() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = connection.execute(
                "SELECT beneficiary_id FROM beneficiaries WHERE beneficiary_id=?",
                (beneficiary_id,),
            ).fetchone()
            if row is None:
                connection.rollback()
                raise LedgerError("unknown beneficiary_id")
            assignments = ", ".join(f"{key}=?" for key in clean)
            connection.execute(
                f"UPDATE beneficiaries SET {assignments}, updated_at=? WHERE beneficiary_id=?",
                (*clean.values(), utc_now(), beneficiary_id),
            )
            event_type = "consent_status_changed" if "consent" in clean else "beneficiary_updated"
            self._append_event(connection, event_type, beneficiary_id, clean)
            connection.commit()

    def aggregates(self, workstream: str | None = None) -> dict[str, Any]:
        """Return privacy-safe distinct-token counts; direct and indirect stay separate."""
        if workstream is not None and workstream not in WORKSTREAMS:
            raise LedgerError("invalid workstream filter")
        where = "WHERE workstream=?" if workstream else ""
        params = (workstream,) if workstream else ()
        with self._session() as connection:
            rows = connection.execute(f"SELECT * FROM beneficiaries {where}", params).fetchall()
        result: dict[str, Any] = {
            "workstream": workstream or "all",
            "record_count": len(rows),
            "direct": {},
            "indirect": {},
            "warning": "direct and indirect groups may overlap; never add them without cross-workstream reconciliation",
        }
        for kind in BENEFICIARY_KIND:
            selected = [row for row in rows if row["beneficiary_kind"] == kind]
            def unique(predicate):
                return len({row["dedupe_token"] for row in selected if predicate(row)})
            result[kind] = {
                "identified": unique(lambda row: True),
                "eligibility_verified": unique(lambda row: row["eligibility"] == "verified"),
                "consented": unique(lambda row: row["consent"] == "active"),
                "active_protection": unique(
                    lambda row: row["eligibility"] == "verified"
                    and row["consent"] == "active"
                    and bool(row["consent_ref"])
                    and row["coverage"] == "active"
                    and bool(row["service_ref"])
                    and bool(row["evidence_ref"])
                ),
                "verified_outcomes": unique(
                    lambda row: row["outcome"] == "verified" and bool(row["evidence_ref"])
                ),
            }
        return result

    def verify_audit_chain(self) -> dict[str, Any]:
        with self._session() as connection:
            rows = connection.execute(
                "SELECT * FROM audit_events ORDER BY sequence"
            ).fetchall()
        previous_hash = GENESIS
        for expected_sequence, row in enumerate(rows, start=1):
            if row["sequence"] != expected_sequence or row["previous_hash"] != previous_hash:
                return {"valid": False, "events": len(rows), "failed_sequence": row["sequence"]}
            event = {
                "event_type": row["event_type"], "subject_id": row["subject_id"],
                "payload_json": row["payload_json"], "previous_hash": row["previous_hash"],
                "created_at": row["created_at"],
            }
            calculated = hashlib.sha256(_canonical(event).encode("utf-8")).hexdigest()
            if not hmac.compare_digest(calculated, row["event_hash"]):
                return {"valid": False, "events": len(rows), "failed_sequence": row["sequence"]}
            previous_hash = row["event_hash"]
        return {"valid": True, "events": len(rows), "head_hash": previous_hash}
