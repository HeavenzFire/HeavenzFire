#!/usr/bin/env python3
"""Privacy-conscious local impact counters; stores keyed pseudonyms, never raw identities."""
from __future__ import annotations

import hashlib
import hmac
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

EVENT_TYPES = {"reached", "engaged", "helped", "verified_outcome"}


@contextmanager
def _connection(database: str | Path):
    """Commit/rollback transaction and always close the SQLite handle (Windows-safe)."""
    connection = sqlite3.connect(database)
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def _subject_token(subject_ref: str, secret: bytes) -> str:
    if not isinstance(subject_ref, str) or not subject_ref.strip():
        raise ValueError("subject_ref must be a non-empty pseudonymous reference")
    if not isinstance(secret, bytes) or len(secret) < 32:
        raise ValueError("impact HMAC secret must be at least 32 bytes")
    return hmac.new(secret, subject_ref.encode("utf-8"), hashlib.sha256).hexdigest()


def initialize(database: str | Path) -> None:
    path = Path(database)
    path.parent.mkdir(parents=True, exist_ok=True)
    with _connection(path) as connection:
        connection.execute("""
            CREATE TABLE IF NOT EXISTS impact_events (
                event_id TEXT PRIMARY KEY,
                month TEXT NOT NULL,
                event_type TEXT NOT NULL CHECK(event_type IN
                    ('reached', 'engaged', 'helped', 'verified_outcome')),
                subject_token TEXT NOT NULL,
                recorded_at TEXT NOT NULL,
                UNIQUE(month, event_type, subject_token)
            )
        """)
        connection.execute(
            "CREATE INDEX IF NOT EXISTS idx_impact_month ON impact_events(month)"
        )


def record_event(
    database: str | Path,
    subject_ref: str,
    event_type: str,
    secret: bytes,
    occurred_at: datetime | None = None,
) -> bool:
    """Record one unique person/event/month; False means it was already counted."""
    if event_type not in EVENT_TYPES:
        raise ValueError(f"event_type must be one of {sorted(EVENT_TYPES)}")
    when = occurred_at or datetime.now(timezone.utc)
    if when.tzinfo is None:
        raise ValueError("occurred_at must be timezone-aware")
    month = when.astimezone(timezone.utc).strftime("%Y-%m")
    token = _subject_token(subject_ref, secret)
    event_id = hashlib.sha256(f"{month}:{event_type}:{token}".encode()).hexdigest()
    with _connection(database) as connection:
        cursor = connection.execute(
            """INSERT OR IGNORE INTO impact_events
               (event_id, month, event_type, subject_token, recorded_at)
               VALUES (?, ?, ?, ?, ?)""",
            (event_id, month, event_type, token, when.astimezone(timezone.utc).isoformat()),
        )
        return cursor.rowcount == 1


def monthly_report(database: str | Path, month: str) -> dict[str, int | str]:
    """Return unique monthly counts; never returns subject tokens or event rows."""
    try:
        datetime.strptime(month, "%Y-%m")
    except ValueError as exc:
        raise ValueError("month must use YYYY-MM") from exc
    report: dict[str, int | str] = {"month": month}
    with sqlite3.connect(database) as connection:
        for event_type in sorted(EVENT_TYPES):
            row = connection.execute(
                "SELECT COUNT(DISTINCT subject_token) FROM impact_events WHERE month=? AND event_type=?",
                (month, event_type),
            ).fetchone()
            report[event_type] = int(row[0])
    return report


def total_report(database: str | Path) -> dict[str, int]:
    """Return distinct subjects per event category across all retained months."""
    report: dict[str, int] = {}
    with sqlite3.connect(database) as connection:
        for event_type in sorted(EVENT_TYPES):
            row = connection.execute(
                "SELECT COUNT(DISTINCT subject_token) FROM impact_events WHERE event_type=?",
                (event_type,),
            ).fetchone()
            report[event_type] = int(row[0])
    return report
