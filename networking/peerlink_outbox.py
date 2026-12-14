"""Minimal durable store-and-forward outbox for PeerLink.

Payloads MUST be end-to-end ciphertext before enqueue. This module does not
encrypt, authenticate, sign, transmit, or acknowledge remote delivery.
"""
from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from pathlib import Path
from typing import Optional


@dataclass(frozen=True)
class OutboxItem:
    message_id: str
    peer_id: str
    ciphertext: bytes
    created_at: int
    expires_at: int
    attempts: int
    lease_until: int


class OfflineOutbox:
    def __init__(self, database: str | Path, *, max_message_bytes: int = 1_048_576):
        if max_message_bytes <= 0:
            raise ValueError("max_message_bytes must be positive")
        self.database = str(database)
        self.max_message_bytes = max_message_bytes
        with self._connect() as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS outbox (
                    message_id TEXT PRIMARY KEY,
                    peer_id TEXT NOT NULL,
                    ciphertext BLOB NOT NULL,
                    created_at INTEGER NOT NULL,
                    expires_at INTEGER NOT NULL,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    state TEXT NOT NULL DEFAULT 'queued'
                        CHECK(state IN ('queued', 'inflight')),
                    next_attempt_at INTEGER NOT NULL DEFAULT 0,
                    lease_until INTEGER NOT NULL DEFAULT 0
                )
            """)
            db.execute(
                "CREATE INDEX IF NOT EXISTS outbox_peer_due "
                "ON outbox(peer_id, state, next_attempt_at, expires_at)"
            )

    def _connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.database, timeout=10, isolation_level=None)
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA synchronous=FULL")
        return db

    def enqueue(
        self, message_id: str, peer_id: str, ciphertext: bytes,
        *, created_at: int, expires_at: int,
    ) -> bool:
        if not message_id or not peer_id:
            raise ValueError("message_id and peer_id are required")
        if not isinstance(ciphertext, bytes) or not ciphertext:
            raise ValueError("ciphertext must be non-empty bytes")
        if len(ciphertext) > self.max_message_bytes:
            raise ValueError("ciphertext exceeds max_message_bytes")
        if expires_at <= created_at:
            raise ValueError("expires_at must be later than created_at")
        try:
            with self._connect() as db:
                db.execute(
                    """INSERT INTO outbox
                       (message_id, peer_id, ciphertext, created_at, expires_at)
                       VALUES (?, ?, ?, ?, ?)""",
                    (message_id, peer_id, sqlite3.Binary(ciphertext),
                     int(created_at), int(expires_at)),
                )
            return True
        except sqlite3.IntegrityError:
            # Same ID is never overwritten: callers must treat it as a duplicate.
            return False

    def claim(
        self, peer_id: str, *, now: int, lease_seconds: int = 30,
        limit: int = 32,
    ) -> list[OutboxItem]:
        if not peer_id or lease_seconds <= 0 or limit <= 0:
            raise ValueError("peer_id, positive lease_seconds and limit required")
        with self._connect() as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("DELETE FROM outbox WHERE expires_at <= ?", (int(now),))
            rows = db.execute(
                """SELECT message_id, peer_id, ciphertext, created_at,
                          expires_at, attempts
                   FROM outbox
                   WHERE peer_id = ? AND expires_at > ?
                     AND ((state = 'queued' AND next_attempt_at <= ?)
                          OR (state = 'inflight' AND lease_until <= ?))
                   ORDER BY expires_at ASC, created_at ASC
                   LIMIT ?""",
                (peer_id, int(now), int(now), int(now), int(limit)),
            ).fetchall()
            claimed: list[OutboxItem] = []
            for row in rows:
                message_id, target, payload, created, expiry, attempts = row
                next_attempts = attempts + 1
                lease_until = int(now) + int(lease_seconds)
                db.execute(
                    """UPDATE outbox SET state='inflight', attempts=?,
                       lease_until=? WHERE message_id=?""",
                    (next_attempts, lease_until, message_id),
                )
                claimed.append(OutboxItem(
                    message_id, target, bytes(payload), created, expiry,
                    next_attempts, lease_until,
                ))
            db.execute("COMMIT")
            return claimed

    def acknowledge(self, message_id: str, *, peer_id: str) -> bool:
        """Remove only a currently leased item for its intended peer."""
        with self._connect() as db:
            cur = db.execute(
                """DELETE FROM outbox
                   WHERE message_id=? AND peer_id=? AND state='inflight'""",
                (message_id, peer_id),
            )
            return cur.rowcount == 1

    def retry(
        self, message_id: str, *, peer_id: str, next_attempt_at: int,
    ) -> bool:
        """Release a lease and schedule a retry; caller computes jitter/backoff."""
        with self._connect() as db:
            cur = db.execute(
                """UPDATE outbox SET state='queued', lease_until=0,
                   next_attempt_at=?
                   WHERE message_id=? AND peer_id=? AND state='inflight'""",
                (int(next_attempt_at), message_id, peer_id),
            )
            return cur.rowcount == 1

    def purge_expired(self, *, now: int) -> int:
        with self._connect() as db:
            cur = db.execute("DELETE FROM outbox WHERE expires_at <= ?", (int(now),))
            return cur.rowcount

    def pending_count(self, *, peer_id: Optional[str] = None) -> int:
        with self._connect() as db:
            if peer_id is None:
                row = db.execute("SELECT COUNT(*) FROM outbox").fetchone()
            else:
                row = db.execute(
                    "SELECT COUNT(*) FROM outbox WHERE peer_id=?", (peer_id,)
                ).fetchone()
            return int(row[0])
