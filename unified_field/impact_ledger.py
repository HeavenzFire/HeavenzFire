"""Privacy-minimized, synthetic-only reach and impact event ledger.

Raw subject/community references are never persisted. HMAC tokens support
within-ledger deduplication; v0.1 deliberately accepts synthetic fixtures only.
"""
from __future__ import annotations

import hashlib
import hmac
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


class ImpactLedgerError(ValueError):
    """Raised when an impact event fails validation."""


EVENT_TYPES = {"reached", "engaged", "helped"}
SCHEMA = """
CREATE TABLE IF NOT EXISTS events (
    event_id TEXT PRIMARY KEY,
    occurred_at TEXT NOT NULL,
    month TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK(event_type IN ('reached','engaged','helped')),
    subject_token TEXT NOT NULL,
    community_token TEXT,
    outcome_code TEXT,
    evidence_ref TEXT,
    synthetic INTEGER NOT NULL CHECK(synthetic = 1)
);
CREATE INDEX IF NOT EXISTS idx_events_month ON events(month);
CREATE INDEX IF NOT EXISTS idx_events_subject ON events(subject_token);
"""


class ImpactLedger:
    """SQLite ledger that stores aggregate-ready keyed pseudonyms, not raw identities."""

    def __init__(self, path: str | Path, pseudonym_key: bytes):
        if not isinstance(pseudonym_key, bytes) or len(pseudonym_key) < 32:
            raise ImpactLedgerError("pseudonym_key must contain at least 32 bytes")
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._key = pseudonym_key
        self.db = sqlite3.connect(str(self.path))
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)
        self.db.commit()

    def close(self) -> None:
        self.db.close()

    def __enter__(self) -> "ImpactLedger":
        return self

    def __exit__(self, *_: Any) -> None:
        self.close()

    def _token(self, namespace: str, value: str | None) -> str | None:
        if value is None:
            return None
        return hmac.new(self._key, f"{namespace}:{value}".encode("utf-8"), hashlib.sha256).hexdigest()

    def record(
        self,
        *,
        subject_ref: str,
        event_type: str,
        consent_confirmed: bool,
        synthetic_fixture: bool,
        community_ref: str | None = None,
        outcome_code: str | None = None,
        evidence_ref: str | None = None,
        event_id: str | None = None,
        occurred_at: str | None = None,
    ) -> str:
        if synthetic_fixture is not True:
            raise ImpactLedgerError("v0.1 accepts synthetic fixtures only; live impact collection is not activated")
        if consent_confirmed is not True:
            raise ImpactLedgerError("explicit consent confirmation is required")
        if not isinstance(subject_ref, str) or not subject_ref.strip() or len(subject_ref) > 256:
            raise ImpactLedgerError("subject_ref must be a non-empty opaque reference")
        if not isinstance(event_type, str) or event_type not in EVENT_TYPES:
            raise ImpactLedgerError("event_type must be reached, engaged, or helped")
        if community_ref is not None and (not isinstance(community_ref, str) or not community_ref.strip() or len(community_ref) > 256):
            raise ImpactLedgerError("community_ref must be a non-empty opaque reference")
        if event_type == "helped" and (not outcome_code or not evidence_ref):
            raise ImpactLedgerError("helped events require an outcome_code and evidence_ref")
        if outcome_code is not None and (not isinstance(outcome_code, str) or len(outcome_code) > 80 or not outcome_code.replace("-", "").replace("_", "").isalnum()):
            raise ImpactLedgerError("outcome_code must be a short machine-readable code")
        if evidence_ref is not None and (not isinstance(evidence_ref, str) or len(evidence_ref) > 256 or evidence_ref.startswith(("http://", "https://"))):
            raise ImpactLedgerError("evidence_ref must be a bounded local reference, not a URL")
        event_id = event_id or str(uuid.uuid4())
        try:
            event_id = str(uuid.UUID(event_id))
        except (ValueError, TypeError) as exc:
            raise ImpactLedgerError("event_id must be a UUID") from exc
        timestamp = occurred_at or datetime.now(timezone.utc).isoformat()
        if not isinstance(timestamp, str):
            raise ImpactLedgerError("occurred_at must be an ISO-8601 timestamp with timezone")
        try:
            parsed = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
            if parsed.tzinfo is None:
                raise ValueError("timezone required")
            month = parsed.astimezone(timezone.utc).strftime("%Y-%m")
        except ValueError as exc:
            raise ImpactLedgerError("occurred_at must be an ISO-8601 timestamp with timezone") from exc

        self.db.execute(
            """INSERT INTO events
            (event_id, occurred_at, month, event_type, subject_token, community_token,
             outcome_code, evidence_ref, synthetic)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)""",
            (event_id, timestamp, month, event_type, self._token("subject", subject_ref),
             self._token("community", community_ref), outcome_code, evidence_ref),
        )
        self.db.commit()
        return event_id

    def report(self, month: str | None = None) -> dict[str, Any]:
        if month is not None and (not isinstance(month, str) or len(month) != 7 or month[4] != "-" or not month[:4].isdigit() or not month[5:].isdigit() or not 1 <= int(month[5:]) <= 12):
            raise ImpactLedgerError("month must use YYYY-MM")
        where = "WHERE month = ?" if month else ""
        args = (month,) if month else ()
        rows = self.db.execute(f"SELECT * FROM events {where}", args).fetchall()
        counts = {kind: len({r["subject_token"] for r in rows if r["event_type"] == kind}) for kind in sorted(EVENT_TYPES)}
        communities = len({r["community_token"] for r in rows if r["community_token"]})
        verified_outcomes = sum(1 for r in rows if r["event_type"] == "helped" and r["outcome_code"] and r["evidence_ref"])
        return {
            "schema_version": "1.0",
            "period": month or "all",
            "synthetic_data_only": True,
            "events_recorded": len(rows),
            "unique_people_reached": counts["reached"],
            "unique_people_engaged": counts["engaged"],
            "unique_people_helped": counts["helped"],
            "communities_represented": communities,
            "documented_outcomes": verified_outcomes,
            "identity_storage": "HMAC pseudonyms only; raw references are not persisted",
            "limitations": ["synthetic fixtures only", "counts are not real-world reach or beneficiary claims"],
        }
