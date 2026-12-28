"Durable, atomic nonce consumption for the pediatric approval reference flow.

This module is a storage primitive only. It does not verify signatures, authenticate
approvers, create payment intents, or enable payment execution. Call it only after
the caller has verified every approval and computed a canonical scope digest.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import sqlite3
from pathlib import Path
from threading import Barrier
from typing import Iterable, Union


PathLike = Union[str, Path]


class NonceAlreadyConsumed(ValueError):
    """Raised when a nonce has already been committed to the durable store."""


@dataclass(frozen=True)
class NonceClaim:
    nonce: str
    scope_digest: str
    expires_at: datetime


class SQLiteNonceStore:
    """Persist nonce consumption across process restarts using SQLite transactions.

    The database must reside on a trusted local filesystem with appropriate OS
    permissions. For production, back up and protect the database and validate
    the filesystem's durability/locking semantics. This class deliberately does
    not create or manage signing keys.
    """

    def __init__(self, database: PathLike) -> None:
        self.database = str(database)
        if self.database != ":memory:":
            Path(self.database).parent.mkdir(parents=True, exist_ok=True)
        connection = self._connect()
        try:
            connection.execute("PRAGMA journal_mode=WAL")
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS consumed_nonces (
                    nonce_digest TEXT PRIMARY KEY,
                    scope_digest TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    consumed_at TEXT NOT NULL
                )
                """
            )
        finally:
            connection.close()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.database, timeout=10.0, isolation_level=None)
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA busy_timeout=10000")
        # synchronous is connection-scoped; set FULL on every connection that can write.
        connection.execute("PRAGMA synchronous=FULL")
        return connection

    @staticmethod
    def _utc(value: datetime, field: str) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError(f"{field} must be timezone-aware")
        return value.astimezone(timezone.utc)

    @staticmethod
    def _digest_nonce(nonce: str) -> str:
        if not isinstance(nonce, str) or not nonce.strip():
            raise ValueError("nonce must be a non-empty string")
        return hashlib.sha256(nonce.encode("utf-8")).hexdigest()

    def consume_many(self, claims: Iterable[NonceClaim], *, now: datetime) -> None:
        """Atomically consume all claims or none.

        A nonce is globally single-use, not merely single-use within one scope.
        An expired claim is rejected before any database mutation occurs.
        """
        current = self._utc(now, "now")
        prepared = []
        seen = set()
        for claim in claims:
            if not isinstance(claim, NonceClaim):
                raise TypeError("claims must contain NonceClaim values")
            digest = self._digest_nonce(claim.nonce)
            if digest in seen:
                raise NonceAlreadyConsumed("duplicate nonce in submitted batch")
            seen.add(digest)
            if not isinstance(claim.scope_digest, str) or not claim.scope_digest.strip():
                raise ValueError("scope_digest must be a non-empty string")
            expiry = self._utc(claim.expires_at, "expires_at")
            if expiry <= current:
                raise ValueError("expired nonce claim")
            prepared.append((digest, claim.scope_digest, expiry.isoformat()))

        if not prepared:
            raise ValueError("at least one nonce claim is required")

        consumed_at = current.isoformat()
        connection = self._connect()
        try:
            connection.execute("BEGIN IMMEDIATE")
            try:
                connection.executemany(
                    """
                    INSERT INTO consumed_nonces
                        (nonce_digest, scope_digest, expires_at, consumed_at)
                    VALUES (?, ?, ?, ?)
                    """,
                    [(digest, scope, expiry, consumed_at)
                     for digest, scope, expiry in prepared],
                )
            except sqlite3.IntegrityError as exc:
                connection.rollback()
                raise NonceAlreadyConsumed(
                    "one or more nonces were already consumed"
                ) from exc
            connection.commit()
        except Exception:
            if connection.in_transaction:
                connection.rollback()
            raise
        finally:
            connection.close()

    def is_consumed(self, nonce: str) -> bool:
        digest = self._digest_nonce(nonce)
        connection = self._connect()
        try:
            row = connection.execute(
                "SELECT 1 FROM consumed_nonces WHERE nonce_digest = ?",
                (digest,),
            ).fetchone()
            return row is not None
        finally:
            connection.close()


if __name__ == "__main__":
    import tempfile
    import unittest
    from datetime import timedelta

    class SQLiteNonceStoreTests(unittest.TestCase):
        def setUp(self):
            self.temp = tempfile.TemporaryDirectory()
            self.database = str(Path(self.temp.name) / "approval-nonces.sqlite3")
            self.now = datetime(2026, 12, 17, 12, 0, tzinfo=timezone.utc)

        def tearDown(self):
            self.temp.cleanup()

        def claim(self, nonce, scope="scope-a", seconds=60):
            return NonceClaim(nonce, scope, self.now + timedelta(seconds=seconds))

        def test_consumption_survives_store_recreation(self):
            SQLiteNonceStore(self.database).consume_many(
                [self.claim("nonce-one")], now=self.now
            )
            reopened = SQLiteNonceStore(self.database)
            self.assertTrue(reopened.is_consumed("nonce-one"))

        def test_replay_is_rejected_across_scopes(self):
            store = SQLiteNonceStore(self.database)
            store.consume_many([self.claim("nonce-one")], now=self.now)
            with self.assertRaises(NonceAlreadyConsumed):
                store.consume_many(
                    [self.claim("nonce-one", scope="different-scope")], now=self.now
                )

        def test_batch_is_atomic_when_one_nonce_was_previously_consumed(self):
            store = SQLiteNonceStore(self.database)
            store.consume_many([self.claim("already-used")], now=self.now)
            with self.assertRaises(NonceAlreadyConsumed):
                store.consume_many(
                    [self.claim("new-one"), self.claim("already-used")], now=self.now
                )
            self.assertFalse(store.is_consumed("new-one"))

        def test_duplicate_nonce_in_same_batch_is_rejected(self):
            store = SQLiteNonceStore(self.database)
            with self.assertRaises(NonceAlreadyConsumed):
                store.consume_many(
                    [self.claim("duplicate"), self.claim("duplicate", scope="scope-b")],
                    now=self.now,
                )
            self.assertFalse(store.is_consumed("duplicate"))

        def test_expired_claim_rejected_without_mutation(self):
            store = SQLiteNonceStore(self.database)
            with self.assertRaises(ValueError):
                store.consume_many([self.claim("expired", seconds=0)], now=self.now)
            self.assertFalse(store.is_consumed("expired"))

        def test_naive_timestamps_are_rejected(self):
            store = SQLiteNonceStore(self.database)
            with self.assertRaises(ValueError):
                store.consume_many(
                    [NonceClaim("nonce", "scope", datetime(2026, 12, 17, 13, 0))],
                    now=self.now,
                )

        def test_empty_batches_are_rejected(self):
            with self.assertRaises(ValueError):
                SQLiteNonceStore(self.database).consume_many([], now=self.now)

        def test_concurrent_connections_allow_exactly_one_nonce_claim(self):
            stores = [SQLiteNonceStore(self.database) for _ in range(12)]
            barrier = Barrier(len(stores))

            def attempt(store):
                barrier.wait(timeout=10)
                try:
                    store.consume_many([self.claim("one-global-winner")], now=self.now)
                    return "accepted"
                except NonceAlreadyConsumed:
                    return "rejected"

            with ThreadPoolExecutor(max_workers=len(stores)) as pool:
                outcomes = list(pool.map(attempt, stores))

            self.assertEqual(outcomes.count("accepted"), 1)
            self.assertEqual(outcomes.count("rejected"), len(stores) - 1)
            self.assertTrue(SQLiteNonceStore(self.database).is_consumed("one-global-winner"))

        def test_each_write_connection_uses_full_synchronous_mode(self):
            store = SQLiteNonceStore(self.database)
            connection = store._connect()
            try:
                mode = connection.execute("PRAGMA synchronous").fetchone()[0]
            finally:
                connection.close()
            self.assertEqual(mode, 2)

    unittest.main()
