"""Durable, atomic nonce consumption for the pediatric approval reference flow.

This module is a storage primitive only. It does not verify signatures, authenticate
approvers, create payment intents, or enable payment execution. Call it only after
the caller has verified every approval and computed a canonical scope digest.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import os
import re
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
            Path(self.database).parent.mkdir(parents=True, exist_ok=True, mode=0o700)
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
        if self.database != ":memory:" and os.name != "nt":
            os.chmod(self.database, 0o600)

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


class CheckpointConflict(ValueError):
    """Raised when a checkpoint does not extend the currently trusted head."""


@dataclass(frozen=True)
class TrustedCheckpoint:
    sequence: int
    anchor_hash: str
    previous_anchor_hash: str
    repository: str
    branch: str
    commit_sha: str
    key_id: str
    recorded_at: datetime


class SQLiteCheckpointAuthority:
    """Durable compare-and-swap authority for signed-anchor rollback floors.

    Keep this database outside the repository and outside the evidence-ledger
    backup/restore domain. SQLite provides local-host transactional serialization,
    not multi-host consensus or protection against an administrator who can rewrite
    the database. A verifier must obtain the returned sequence and anchor hash from
    this independently controlled authority before verifying a signed anchor.
    """

    ZERO_HASH = "0" * 64
    HASH_RE = re.compile(r"^[a-f0-9]{64}$")
    COMMIT_RE = re.compile(r"^[a-f0-9]{40}$")

    def __init__(self, database: PathLike) -> None:
        if str(database) == ":memory:":
            raise ValueError("checkpoint authority requires a durable file-backed database")
        repository_root = Path(__file__).resolve().parents[1]
        resolved_database = Path(database).expanduser().resolve()
        if resolved_database == repository_root or repository_root in resolved_database.parents:
            raise ValueError("checkpoint authority database must be outside the repository")
        self.database = str(resolved_database)
        Path(self.database).parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        connection = self._connect()
        try:
            connection.execute("PRAGMA journal_mode=WAL")
            connection.execute("""
                CREATE TABLE IF NOT EXISTS trusted_checkpoint (
                    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                    sequence INTEGER NOT NULL CHECK (sequence >= 0),
                    anchor_hash TEXT NOT NULL,
                    repository TEXT NOT NULL,
                    branch TEXT NOT NULL,
                    commit_sha TEXT NOT NULL,
                    key_id TEXT NOT NULL,
                    recorded_at TEXT NOT NULL
                )
            """)
            connection.execute("""
                CREATE TABLE IF NOT EXISTS trusted_checkpoint_history (
                    sequence INTEGER PRIMARY KEY CHECK (sequence >= 0),
                    previous_anchor_hash TEXT NOT NULL,
                    anchor_hash TEXT NOT NULL UNIQUE,
                    repository TEXT NOT NULL,
                    branch TEXT NOT NULL,
                    commit_sha TEXT NOT NULL,
                    key_id TEXT NOT NULL,
                    recorded_at TEXT NOT NULL
                )
            """)
            genesis_time = datetime.now(timezone.utc).isoformat()
            connection.execute("""
                INSERT OR IGNORE INTO trusted_checkpoint
                    (singleton, sequence, anchor_hash, repository, branch,
                     commit_sha, key_id, recorded_at)
                VALUES (1, 0, ?, '', '', '', '', ?)
            """, (self.ZERO_HASH, genesis_time))
            connection.execute("""
                INSERT OR IGNORE INTO trusted_checkpoint_history
                    (sequence, previous_anchor_hash, anchor_hash, repository,
                     branch, commit_sha, key_id, recorded_at)
                VALUES (0, ?, ?, '', '', '', '', ?)
            """, (self.ZERO_HASH, self.ZERO_HASH, genesis_time))
        finally:
            connection.close()
        # Restrict the authority database to its owning OS account on POSIX.
        # Windows ACLs must be provisioned and audited by the deployment operator.
        if os.name != "nt":
            os.chmod(self.database, 0o600)

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.database, timeout=15.0, isolation_level=None)
        connection.execute("PRAGMA busy_timeout=15000")
        connection.execute("PRAGMA synchronous=FULL")
        return connection

    @classmethod
    def _hash(cls, value: str, field: str) -> str:
        if not isinstance(value, str) or not cls.HASH_RE.fullmatch(value):
            raise ValueError(f"{field} must be lowercase SHA-256 hex")
        return value

    def current(self) -> TrustedCheckpoint:
        connection = self._connect()
        try:
            rows = connection.execute("""
                SELECT sequence, previous_anchor_hash, anchor_hash, repository,
                       branch, commit_sha, key_id, recorded_at
                FROM trusted_checkpoint_history ORDER BY sequence ASC
            """).fetchall()
            if not rows:
                raise RuntimeError("checkpoint authority history missing")
            expected_previous = self.ZERO_HASH
            previous_sequence = -1
            for row in rows:
                sequence, previous, anchor_hash = row[0], row[1], row[2]
                if (not isinstance(sequence, int) or sequence <= previous_sequence or
                        (previous_sequence < 0 and sequence != 0) or
                        previous != expected_previous):
                    raise RuntimeError("checkpoint authority history chain invalid")
                self._hash(anchor_hash, "stored_anchor_hash")
                previous_sequence = sequence
                expected_previous = anchor_hash
            sequence, previous, anchor_hash, repository, branch, commit_sha, key_id, recorded_at = rows[-1]
            head = connection.execute("""
                SELECT sequence, anchor_hash FROM trusted_checkpoint WHERE singleton = 1
            """).fetchone()
            if head != (sequence, anchor_hash):
                raise RuntimeError("checkpoint authority head/history mismatch")
            return TrustedCheckpoint(
                sequence, anchor_hash, previous, repository, branch, commit_sha,
                key_id, datetime.fromisoformat(recorded_at)
            )
        finally:
            connection.close()

    def advance(self, *, expected_sequence: int, expected_anchor_hash: str,
                sequence: int, anchor_hash: str, repository: str, branch: str,
                commit_sha: str, key_id: str, recorded_at: datetime) -> TrustedCheckpoint:
        """Atomically advance the ledger-sequence checkpoint using compare-and-swap.

        expected_anchor_hash is the caller's previously read trusted head.
        This method stores the new anchor hash only after the expected head matches.
        It does not verify Ed25519 signatures; call it only after signature,
        manifest, ledger and repository/branch/commit verification have succeeded.
        """
        if not isinstance(expected_sequence, int) or isinstance(expected_sequence, bool) or expected_sequence < 0:
            raise ValueError("expected_sequence must be a non-negative integer")
        if not isinstance(sequence, int) or isinstance(sequence, bool) or sequence <= expected_sequence:
            raise ValueError("checkpoint sequence must advance monotonically")
        expected_hash = self._hash(expected_anchor_hash, "expected_anchor_hash")
        new_hash = self._hash(anchor_hash, "anchor_hash")
        if not isinstance(repository, str) or not repository.strip() or len(repository) > 200:
            raise ValueError("repository is required")
        if not isinstance(branch, str) or not branch.strip() or len(branch) > 255:
            raise ValueError("branch is required")
        if not isinstance(commit_sha, str) or not self.COMMIT_RE.fullmatch(commit_sha):
            raise ValueError("commit_sha must be a 40-character lowercase commit SHA")
        self._hash(key_id, "key_id")
        timestamp = SQLiteNonceStore._utc(recorded_at, "recorded_at").isoformat()

        connection = self._connect()
        try:
            connection.execute("BEGIN IMMEDIATE")
            row = connection.execute("""
                SELECT sequence, anchor_hash FROM trusted_checkpoint WHERE singleton = 1
            """).fetchone()
            if row is None or row[0] != expected_sequence or row[1] != expected_hash:
                raise CheckpointConflict("trusted checkpoint changed; refresh authority state")
            connection.execute("""
                INSERT INTO trusted_checkpoint_history
                    (sequence, previous_anchor_hash, anchor_hash, repository,
                     branch, commit_sha, key_id, recorded_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """, (sequence, expected_hash, new_hash, repository, branch,
                  commit_sha, key_id, timestamp))
            connection.execute("""
                UPDATE trusted_checkpoint
                SET sequence = ?, anchor_hash = ?, repository = ?, branch = ?,
                    commit_sha = ?, key_id = ?, recorded_at = ?
                WHERE singleton = 1
            """, (sequence, new_hash, repository, branch, commit_sha, key_id, timestamp))
            connection.commit()
        except Exception:
            if connection.in_transaction:
                connection.rollback()
            raise
        finally:
            connection.close()
        return TrustedCheckpoint(sequence, new_hash, expected_hash, repository,
                                  branch, commit_sha, key_id, datetime.fromisoformat(timestamp))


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

        def test_nonce_database_is_owner_only_on_posix(self):
            if os.name == "nt":
                self.skipTest("Windows ACL validation is deployment-specific")
            store = SQLiteNonceStore(self.database)
            mode = os.stat(self.database).st_mode & 0o777
            self.assertEqual(mode, 0o600)

        def test_each_write_connection_uses_full_synchronous_mode(self):
            store = SQLiteNonceStore(self.database)
            connection = store._connect()
            try:
                mode = connection.execute("PRAGMA synchronous").fetchone()[0]
            finally:
                connection.close()
            self.assertEqual(mode, 2)


    class SQLiteCheckpointAuthorityTests(unittest.TestCase):
        def setUp(self):
            self.temp = tempfile.TemporaryDirectory()
            self.database = str(Path(self.temp.name) / "shared-authority.sqlite3")
            self.now = datetime(2026, 12, 28, 12, 0, tzinfo=timezone.utc)
            self.authority = SQLiteCheckpointAuthority(self.database)

        def tearDown(self):
            self.temp.cleanup()

        def advance_one(self, authority=None):
            authority = authority or self.authority
            current = authority.current()
            return authority.advance(
                expected_sequence=current.sequence,
                expected_anchor_hash=current.anchor_hash,
                sequence=current.sequence + 1,
                anchor_hash="a" * 64,
                repository="HeavenzFire/HeavenzFire",
                branch="fix/hive-orchestrator-ready",
                commit_sha="b" * 40,
                key_id="c" * 64,
                recorded_at=self.now,
            )

        def test_genesis_is_explicit_and_persisted(self):
            current = self.authority.current()
            self.assertEqual(current.sequence, 0)
            self.assertEqual(current.anchor_hash, SQLiteCheckpointAuthority.ZERO_HASH)
            saved = self.advance_one()
            reopened = SQLiteCheckpointAuthority(self.database).current()
            self.assertEqual(reopened.sequence, 1)
            self.assertEqual(reopened.anchor_hash, saved.anchor_hash)

        def test_checkpoint_rejects_non_increasing_sequence(self):
            with self.assertRaises(ValueError):
                self.authority.advance(
                    expected_sequence=0, expected_anchor_hash="0" * 64,
                    sequence=0, anchor_hash="a" * 64,
                    repository="HeavenzFire/HeavenzFire",
                    branch="fix/hive-orchestrator-ready", commit_sha="b" * 40,
                    key_id="c" * 64, recorded_at=self.now,
                )

        def test_checkpoint_allows_ledger_sequence_gaps_but_never_rollback(self):
            current = self.authority.current()
            saved = self.authority.advance(
                expected_sequence=current.sequence,
                expected_anchor_hash=current.anchor_hash,
                sequence=4, anchor_hash="a" * 64,
                repository="HeavenzFire/HeavenzFire",
                branch="fix/hive-orchestrator-ready", commit_sha="b" * 40,
                key_id="c" * 64, recorded_at=self.now,
            )
            self.assertEqual(saved.sequence, 4)
            with self.assertRaises(ValueError):
                self.authority.advance(
                    expected_sequence=4, expected_anchor_hash=saved.anchor_hash,
                    sequence=3, anchor_hash="d" * 64,
                    repository="HeavenzFire/HeavenzFire",
                    branch="fix/hive-orchestrator-ready", commit_sha="b" * 40,
                    key_id="c" * 64, recorded_at=self.now,
                )

        def test_stale_or_wrong_predecessor_is_rejected(self):
            self.advance_one()
            with self.assertRaises(CheckpointConflict):
                self.authority.advance(
                    expected_sequence=0, expected_anchor_hash="0" * 64,
                    sequence=1, anchor_hash="d" * 64,
                    repository="HeavenzFire/HeavenzFire",
                    branch="fix/hive-orchestrator-ready", commit_sha="b" * 40,
                    key_id="c" * 64, recorded_at=self.now,
                )

        def test_parallel_competing_successors_have_one_winner(self):
            authorities = [SQLiteCheckpointAuthority(self.database) for _ in range(10)]
            barrier = Barrier(len(authorities))

            def attempt(pair):
                index, authority = pair
                barrier.wait(timeout=10)
                try:
                    authority.advance(
                        expected_sequence=0, expected_anchor_hash="0" * 64,
                        sequence=1, anchor_hash=f"{index + 1:064x}",
                        repository="HeavenzFire/HeavenzFire",
                        branch="fix/hive-orchestrator-ready", commit_sha="b" * 40,
                        key_id="c" * 64, recorded_at=self.now,
                    )
                    return "accepted"
                except CheckpointConflict:
                    return "conflict"

            with ThreadPoolExecutor(max_workers=len(authorities)) as pool:
                outcomes = list(pool.map(attempt, enumerate(authorities)))
            self.assertEqual(outcomes.count("accepted"), 1)
            self.assertEqual(outcomes.count("conflict"), 9)
            self.assertEqual(self.authority.current().sequence, 1)

        def test_second_checkpoint_must_extend_first(self):
            first = self.advance_one()
            second = self.authority.advance(
                expected_sequence=1, expected_anchor_hash=first.anchor_hash,
                sequence=2, anchor_hash="d" * 64,
                repository="HeavenzFire/HeavenzFire",
                branch="fix/hive-orchestrator-ready", commit_sha="e" * 40,
                key_id="c" * 64, recorded_at=self.now,
            )
            self.assertEqual(second.previous_anchor_hash, first.anchor_hash)
            self.assertEqual(self.authority.current().sequence, 2)

        def test_invalid_anchor_and_key_hashes_are_rejected(self):
            with self.assertRaises(ValueError):
                self.authority.advance(
                    expected_sequence=0, expected_anchor_hash="0" * 64,
                    sequence=1, anchor_hash="not-a-hash",
                    repository="HeavenzFire/HeavenzFire",
                    branch="fix/hive-orchestrator-ready", commit_sha="b" * 40,
                    key_id="c" * 64, recorded_at=self.now,
                )


        def test_missing_genesis_checkpoint_is_detected(self):
            self.advance_one()
            connection = sqlite3.connect(self.database)
            try:
                connection.execute("DELETE FROM trusted_checkpoint_history WHERE sequence = 0")
                connection.commit()
            finally:
                connection.close()
            with self.assertRaisesRegex(RuntimeError, "history chain invalid"):
                self.authority.current()

        def test_truncated_history_is_detected_against_authority_head(self):
            self.advance_one()
            connection = sqlite3.connect(self.database)
            try:
                connection.execute("DELETE FROM trusted_checkpoint_history WHERE sequence = 1")
                connection.commit()
            finally:
                connection.close()
            with self.assertRaisesRegex(RuntimeError, "history chain invalid|head/history mismatch"):
                self.authority.current()

        def test_authority_rejects_repository_local_database_path(self):
            repository_root = Path(__file__).resolve().parents[1]
            with self.assertRaisesRegex(ValueError, "outside the repository"):
                SQLiteCheckpointAuthority(repository_root / "forbidden-checkpoint.sqlite3")

        def test_authority_database_is_owner_only_on_posix(self):
            if os.name == "nt":
                self.skipTest("Windows ACL validation is deployment-specific")
            mode = os.stat(self.database).st_mode & 0o777
            self.assertEqual(mode, 0o600)

        def test_authority_database_uses_full_synchronous_mode(self):
            connection = self.authority._connect()
            try:
                self.assertEqual(connection.execute("PRAGMA synchronous").fetchone()[0], 2)
            finally:
                connection.close()

    unittest.main()
