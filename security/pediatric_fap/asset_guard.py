"""Fail-closed authorization and atomic coordination primitives.

Synthetic/reference-only. No patient data, allocation API, or payment adapter.
Production signature verification is supplied through the trusted_verifier
callback; security.asset_guard.ed25519_principal_verifier provides the
public-snapshot Ed25519 adapter. This module never creates signing keys.
"""
from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum
from contextlib import contextmanager
from pathlib import Path
import hashlib
import json
import math
import secrets
import sqlite3
import time
from typing import Callable, Iterator


class Decision(IntEnum):
    DENY = -1
    ABSTAIN = 0
    ALLOW = 1


PAYMENT_EXECUTION_ENABLED = False
SINGLE_PRINCIPAL_ACTIONS = frozenset({"pediatric.review"})
DUAL_PRINCIPAL_ACTIONS = frozenset({
    "pediatric.award.authorization",
    "fund.allocation.authorization",
    "payment.execution.authorization",
})


def _finite_number(value: object) -> bool:
    return type(value) in (int, float) and math.isfinite(value)


def canonical(value: object) -> bytes:
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")


def compose_decisions(*values: int | Decision) -> Decision:
    """Conservative composition: DENY dominates, then ABSTAIN, then ALLOW."""
    if not values:
        return Decision.ABSTAIN
    normalized = []
    for value in values:
        if type(value) not in (int, Decision) or int(value) not in (-1, 0, 1):
            raise ValueError("invalid_ternary_decision")
        normalized.append(int(value))
    return Decision(min(normalized))


@dataclass(frozen=True)
class SignedAuthorization:
    decision: int
    subject_id: str
    action: str
    resource_digest: str
    policy_digest: str
    issuer_id: str
    principal_id: str
    key_id: str
    nonce: str
    issued_at: float
    expires_at: float
    signature_hex: str


def _protocol_integer(value: object) -> int:
    """Normalize integral Python floats to the JSON number form used by JS."""
    if type(value) not in (int, float) or not math.isfinite(value):
        raise ValueError("authorization_timestamp_invalid")
    if isinstance(value, float) and not value.is_integer():
        raise ValueError("authorization_timestamp_must_be_integral")
    normalized = int(value)
    if abs(normalized) > (1 << 53) - 1:
        raise ValueError("authorization_timestamp_out_of_range")
    return normalized


def authorization_payload(record: SignedAuthorization) -> bytes:
    """Canonical v1 bytes shared with Node; signature excluded.

    Authorization timestamps are integral Unix seconds. Python's 1800.0 and
    JavaScript's 1800 serialize differently unless normalized before signing.
    """
    return canonical({
        "schema": "heavenzfire.authorization.v1",
        "decision": record.decision,
        "subject_id": record.subject_id,
        "action": record.action,
        "resource_digest": record.resource_digest,
        "policy_digest": record.policy_digest,
        "issuer_id": record.issuer_id,
        "principal_id": record.principal_id,
        "key_id": record.key_id,
        "nonce": record.nonce,
        "issued_at": _protocol_integer(record.issued_at),
        "expires_at": _protocol_integer(record.expires_at),
    })


@dataclass(frozen=True)
class Lease:
    task_id: str
    worker_id: str
    lease_token: str
    lease_until: float
    attempt: int


class CoordinatorError(RuntimeError):
    pass


class CoordinatorStore:
    """SQLite transactional task coordinator, nonce registry and hash ledger.

    SQLite BEGIN IMMEDIATE serializes claims/nonce consumption across local
    processes sharing this database. Use a local filesystem with reliable
    locking; do not place this reference store on an unverified network FS.
    """

    def __init__(self, path: str | Path):
        self.path = str(path)
        Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        db = self._connect()
        try:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS tasks (
                    task_id TEXT PRIMARY KEY,
                    idempotency_key TEXT NOT NULL UNIQUE,
                    payload_digest TEXT NOT NULL,
                    state TEXT NOT NULL CHECK(state IN ('QUEUED','RUNNING','COMPLETED')),
                    owner TEXT,
                    lease_token TEXT,
                    lease_until REAL,
                    attempt INTEGER NOT NULL DEFAULT 0,
                    result_digest TEXT,
                    authorization_required INTEGER NOT NULL DEFAULT 0
                        CHECK(authorization_required IN (0, 1))
                );
                CREATE TABLE IF NOT EXISTS used_nonces (
                    nonce TEXT PRIMARY KEY,
                    authorization_digest TEXT NOT NULL,
                    consumed_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS ledger (
                    sequence INTEGER PRIMARY KEY,
                    event_json TEXT NOT NULL,
                    previous_hash TEXT NOT NULL,
                    record_hash TEXT NOT NULL UNIQUE
                );
                CREATE TRIGGER IF NOT EXISTS ledger_no_update
                BEFORE UPDATE ON ledger BEGIN
                    SELECT RAISE(ABORT, 'append_only_ledger');
                END;
                CREATE TRIGGER IF NOT EXISTS ledger_no_delete
                BEFORE DELETE ON ledger BEGIN
                    SELECT RAISE(ABORT, 'append_only_ledger');
                END;
            """)
            task_columns = {row["name"] for row in db.execute("PRAGMA table_info(tasks)")}
            if "authorization_required" not in task_columns:
                db.execute(
                    "ALTER TABLE tasks ADD COLUMN authorization_required "
                    "INTEGER NOT NULL DEFAULT 0"
                )
        finally:
            db.close()

    def _connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA busy_timeout=10000")
        db.execute("PRAGMA foreign_keys=ON")
        return db

    @contextmanager
    def _transaction(self) -> Iterator[sqlite3.Connection]:
        db = self._connect()
        try:
            db.execute("BEGIN IMMEDIATE")
            yield db
            db.execute("COMMIT")
        except Exception:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise
        finally:
            db.close()

    @staticmethod
    def _append_event(db: sqlite3.Connection, event: dict) -> str:
        row = db.execute(
            "SELECT sequence, record_hash FROM ledger ORDER BY sequence DESC LIMIT 1"
        ).fetchone()
        sequence = 1 if row is None else row["sequence"] + 1
        previous = "0" * 64 if row is None else row["record_hash"]
        event_json = canonical(event).decode("utf-8")
        body = {"sequence": sequence, "event": json.loads(event_json),
                "previous_hash": previous}
        digest = hashlib.sha256(canonical(body)).hexdigest()
        db.execute(
            "INSERT INTO ledger(sequence,event_json,previous_hash,record_hash) "
            "VALUES(?,?,?,?)",
            (sequence, event_json, previous, digest),
        )
        return digest

    def submit_task(self, idempotency_key: str, payload: bytes | str,
                    task_id: str | None = None,
                    authorization_required: bool = False) -> tuple[str, bool]:
        if not isinstance(idempotency_key, str) or not idempotency_key:
            raise ValueError("idempotency_key_required")
        if type(authorization_required) is not bool:
            raise ValueError("authorization_required_must_be_boolean")
        raw = payload.encode("utf-8") if isinstance(payload, str) else payload
        if not isinstance(raw, bytes):
            raise ValueError("payload_must_be_bytes_or_text")
        digest = hashlib.sha256(raw).hexdigest()
        task_id = task_id or secrets.token_hex(16)
        if not isinstance(task_id, str) or not task_id:
            raise ValueError("task_id_required")
        with self._transaction() as db:
            existing = db.execute(
                "SELECT task_id,payload_digest,authorization_required FROM tasks WHERE idempotency_key=?",
                (idempotency_key,),
            ).fetchone()
            if existing:
                if (existing["payload_digest"] != digest
                        or bool(existing["authorization_required"]) != authorization_required):
                    raise CoordinatorError("idempotency_key_payload_or_policy_mismatch")
                return existing["task_id"], False
            db.execute(
                "INSERT INTO tasks(task_id,idempotency_key,payload_digest,state,authorization_required) "
                "VALUES(?,?,?,'QUEUED',?)",
                (task_id, idempotency_key, digest, int(authorization_required)),
            )
            self._append_event(db, {"type": "TASK_QUEUED", "task_id": task_id,
                                    "idempotency_key": idempotency_key,
                                    "payload_digest": digest})
            return task_id, True

    def claim_task(self, task_id: str, worker_id: str, now: float | None = None,
                   lease_seconds: float = 30.0) -> Lease | None:
        now = time.time() if now is None else now
        if (not isinstance(worker_id, str) or not worker_id
                or not _finite_number(now) or not _finite_number(lease_seconds)
                or lease_seconds <= 0):
            raise ValueError("invalid_claim_parameters")
        with self._transaction() as db:
            row = db.execute("SELECT * FROM tasks WHERE task_id=?", (task_id,)).fetchone()
            if row is None or row["state"] == "COMPLETED":
                return None
            if row["authorization_required"]:
                return None
            if row["state"] == "RUNNING" and row["lease_until"] > now:
                return None
            token = secrets.token_hex(32)
            until = now + lease_seconds
            attempt = row["attempt"] + 1
            db.execute(
                "UPDATE tasks SET state='RUNNING',owner=?,lease_token=?,lease_until=?,attempt=? "
                "WHERE task_id=?",
                (worker_id, token, until, attempt, task_id),
            )
            self._append_event(db, {"type": "TASK_CLAIMED", "task_id": task_id,
                                    "worker_id": worker_id, "lease_until": until,
                                    "attempt": attempt})
            return Lease(task_id, worker_id, token, until, attempt)


    def authorize_and_claim(
        self,
        records: tuple[SignedAuthorization, ...] | list[SignedAuthorization],
        trusted_verifier: Callable[[str, str, bytes, bytes], bool] | None,
        expected_scope: dict[str, str],
        task_id: str,
        worker_id: str,
        now: float,
        lease_seconds: float = 30.0,
    ) -> tuple[Decision, Lease | None]:
        """Atomically verify dual ALLOW, consume both nonces, claim task and log.

        This is a local SQLite reference boundary for synthetic tasks only.
        Payment execution is explicitly excluded.
        """
        if (trusted_verifier is None or not _finite_number(now)
                or not _finite_number(lease_seconds) or lease_seconds <= 0
                or not isinstance(task_id, str) or not task_id
                or not isinstance(worker_id, str) or not worker_id):
            return Decision.ABSTAIN, None
        if not isinstance(records, (tuple, list)) or len(records) != 2:
            return Decision.ABSTAIN, None
        if any(not isinstance(record, SignedAuthorization) for record in records):
            return Decision.ABSTAIN, None
        if records[0].principal_id == records[1].principal_id:
            return Decision.DENY, None

        verified = []
        for record in records:
            if (type(record.decision) is not int or record.decision not in (-1, 0, 1)
                    or not all(isinstance(value, str) and value for value in (
                        record.subject_id, record.action, record.resource_digest,
                        record.policy_digest, record.issuer_id, record.principal_id,
                        record.key_id, record.nonce, record.signature_hex))
                    or not _finite_number(record.issued_at)
                    or not _finite_number(record.expires_at)
                    or record.expires_at <= record.issued_at
                    or record.issued_at > now or now >= record.expires_at):
                return Decision.ABSTAIN, None
            scope = {"subject_id": record.subject_id, "action": record.action,
                     "resource_digest": record.resource_digest,
                     "policy_digest": record.policy_digest}
            if scope != expected_scope:
                return Decision.DENY, None
            if record.action not in {
                "pediatric.award.authorization", "fund.allocation.authorization"
            }:
                return Decision.ABSTAIN, None
            try:
                signature = bytes.fromhex(record.signature_hex)
                if not signature or trusted_verifier(
                    record.principal_id, record.key_id, authorization_payload(record), signature
                ) is not True:
                    return Decision.DENY, None
            except Exception:
                return Decision.ABSTAIN, None
            payload = authorization_payload(record)
            verified.append((record, payload))

        combined = compose_decisions(*(record.decision for record, _ in verified))
        digests = [hashlib.sha256(payload).hexdigest() for _, payload in verified]
        try:
            with self._transaction() as db:
                task = db.execute(
                    "SELECT * FROM tasks WHERE task_id=?", (task_id,)
                ).fetchone()
                if (task is None or task["state"] == "COMPLETED"
                        or not task["authorization_required"]):
                    return Decision.DENY, None
                if task["state"] == "RUNNING" and task["lease_until"] > now:
                    return Decision.ABSTAIN, None

                for (record, _), digest in zip(verified, digests):
                    db.execute(
                        "INSERT INTO used_nonces(nonce,authorization_digest,consumed_at) "
                        "VALUES(?,?,?)", (record.nonce, digest, now)
                    )
                self._append_event(db, {
                    "type": "DUAL_AUTHORIZATION_FOR_TASK_CLAIM",
                    "decision": int(combined),
                    "task_id": task_id,
                    "principal_ids": sorted(record.principal_id for record, _ in verified),
                    "authorization_digests": digests,
                })
                if combined is not Decision.ALLOW:
                    return combined, None

                token = secrets.token_hex(32)
                until = now + lease_seconds
                attempt = task["attempt"] + 1
                db.execute(
                    "UPDATE tasks SET state='RUNNING',owner=?,lease_token=?,"
                    "lease_until=?,attempt=? WHERE task_id=?",
                    (worker_id, token, until, attempt, task_id),
                )
                self._append_event(db, {
                    "type": "TASK_CLAIMED_AFTER_DUAL_AUTHORIZATION",
                    "task_id": task_id, "worker_id": worker_id,
                    "lease_until": until, "attempt": attempt,
                })
                return combined, Lease(task_id, worker_id, token, until, attempt)
        except sqlite3.IntegrityError:
            return Decision.DENY, None
        except Exception:
            return Decision.ABSTAIN, None

    def complete_task(self, lease: Lease, result: bytes | str,
                      now: float | None = None) -> bool:
        now = time.time() if now is None else now
        raw = result.encode("utf-8") if isinstance(result, str) else result
        if not isinstance(lease, Lease) or not isinstance(raw, bytes) or not _finite_number(now):
            raise ValueError("invalid_completion")
        digest = hashlib.sha256(raw).hexdigest()
        with self._transaction() as db:
            row = db.execute("SELECT * FROM tasks WHERE task_id=?",
                             (lease.task_id,)).fetchone()
            if row is None:
                return False
            if row["state"] == "COMPLETED":
                return row["result_digest"] == digest
            if (row["state"] != "RUNNING" or row["owner"] != lease.worker_id
                    or row["lease_token"] != lease.lease_token
                    or row["lease_until"] <= now):
                return False
            db.execute(
                "UPDATE tasks SET state='COMPLETED',result_digest=?,lease_token=NULL,"
                "lease_until=NULL WHERE task_id=?",
                (digest, lease.task_id),
            )
            self._append_event(db, {"type": "TASK_COMPLETED",
                                    "task_id": lease.task_id,
                                    "worker_id": lease.worker_id,
                                    "result_digest": digest})
            return True

    def authorize(self, record: SignedAuthorization,
                  trusted_verifier: Callable[[str, str, bytes, bytes], bool] | None,
                  expected_scope: dict[str, str], now: float) -> Decision:
        """Verify signature/scope, then atomically consume nonce and append evidence."""
        if trusted_verifier is None:
            return Decision.ABSTAIN
        if not isinstance(record, SignedAuthorization):
            return Decision.ABSTAIN
        if (type(record.decision) is not int or record.decision not in (-1, 0, 1)
                or not all(isinstance(v, str) and v for v in (
                    record.subject_id, record.action, record.resource_digest,
                    record.policy_digest, record.issuer_id, record.principal_id,
                    record.key_id, record.nonce, record.signature_hex))
                or not _finite_number(record.issued_at)
                or not _finite_number(record.expires_at)
                or not _finite_number(now)
                or record.expires_at <= record.issued_at
                or record.issued_at > now or now >= record.expires_at):
            return Decision.ABSTAIN
        scope = {"subject_id": record.subject_id, "action": record.action,
                 "resource_digest": record.resource_digest,
                 "policy_digest": record.policy_digest}
        if scope != expected_scope:
            return Decision.DENY
        if record.action not in SINGLE_PRINCIPAL_ACTIONS:
            return Decision.ABSTAIN
        try:
            signature = bytes.fromhex(record.signature_hex)
            if not signature or trusted_verifier(
                    record.principal_id, record.key_id, authorization_payload(record), signature) is not True:
                return Decision.DENY
        except Exception:
            return Decision.ABSTAIN
        auth_digest = hashlib.sha256(authorization_payload(record)).hexdigest()
        try:
            with self._transaction() as db:
                db.execute(
                    "INSERT INTO used_nonces(nonce,authorization_digest,consumed_at) "
                    "VALUES(?,?,?)", (record.nonce, auth_digest, now)
                )
                self._append_event(db, {
                    "type": "SIGNED_AUTHORIZATION",
                    "decision": record.decision,
                    "issuer_id": record.issuer_id,
                    "key_id": record.key_id,
                    "nonce_digest": hashlib.sha256(record.nonce.encode()).hexdigest(),
                    "authorization_digest": auth_digest,
                })
            return Decision(record.decision)
        except sqlite3.IntegrityError:
            return Decision.DENY
        except Exception:
            return Decision.ABSTAIN

    def authorize_dual(self, records: tuple[SignedAuthorization, ...] | list[SignedAuthorization],
                       trusted_verifier: Callable[[str, str, bytes, bytes], bool] | None,
                       expected_scope: dict[str, str], now: float) -> Decision:
        """Atomically consume exactly two distinct signed principal decisions.

        This is an authorization primitive only. It does not allocate funds,
        create a payment instruction, or execute a transaction.
        """
        if trusted_verifier is None or not _finite_number(now):
            return Decision.ABSTAIN
        if not isinstance(records, (tuple, list)) or len(records) != 2:
            return Decision.ABSTAIN
        if any(not isinstance(record, SignedAuthorization) for record in records):
            return Decision.ABSTAIN
        if records[0].principal_id == records[1].principal_id:
            return Decision.DENY

        verified = []
        for record in records:
            if (type(record.decision) is not int or record.decision not in (-1, 0, 1)
                    or not all(isinstance(v, str) and v for v in (
                        record.subject_id, record.action, record.resource_digest,
                        record.policy_digest, record.issuer_id, record.principal_id,
                        record.key_id, record.nonce, record.signature_hex))
                    or not _finite_number(record.issued_at)
                    or not _finite_number(record.expires_at)
                    or record.expires_at <= record.issued_at
                    or record.issued_at > now or now >= record.expires_at):
                return Decision.ABSTAIN
            scope = {"subject_id": record.subject_id, "action": record.action,
                     "resource_digest": record.resource_digest,
                     "policy_digest": record.policy_digest}
            if scope != expected_scope:
                return Decision.DENY
            if record.action not in DUAL_PRINCIPAL_ACTIONS:
                return Decision.ABSTAIN
            try:
                signature = bytes.fromhex(record.signature_hex)
                if not signature or trusted_verifier(
                        record.principal_id, record.key_id, authorization_payload(record), signature) is not True:
                    return Decision.DENY
            except Exception:
                return Decision.ABSTAIN
            verified.append((record, authorization_payload(record)))

        combined = compose_decisions(*(record.decision for record, _ in verified))
        auth_digests = [
            hashlib.sha256(payload).hexdigest() for _, payload in verified
        ]
        try:
            with self._transaction() as db:
                for (record, _), digest in zip(verified, auth_digests):
                    db.execute(
                        "INSERT INTO used_nonces(nonce,authorization_digest,consumed_at) "
                        "VALUES(?,?,?)", (record.nonce, digest, now)
                    )
                self._append_event(db, {
                    "type": "DUAL_SIGNED_AUTHORIZATION",
                    "decision": int(combined),
                    "principal_ids": sorted(record.principal_id for record, _ in verified),
                    "authorization_digests": auth_digests,
                })
            return combined
        except sqlite3.IntegrityError:
            return Decision.DENY
        except Exception:
            return Decision.ABSTAIN

    def verify_ledger(self) -> dict:
        try:
            db = self._connect()
            try:
                rows = db.execute("SELECT * FROM ledger ORDER BY sequence").fetchall()
            finally:
                db.close()
            previous = "0" * 64
            for expected_sequence, row in enumerate(rows, 1):
                if row["sequence"] != expected_sequence or row["previous_hash"] != previous:
                    return {"valid": False, "count": expected_sequence - 1,
                            "reason": "sequence_or_previous_hash_mismatch"}
                event = json.loads(row["event_json"])
                body = {"sequence": expected_sequence, "event": event,
                        "previous_hash": previous}
                digest = hashlib.sha256(canonical(body)).hexdigest()
                if digest != row["record_hash"]:
                    return {"valid": False, "count": expected_sequence - 1,
                            "reason": "record_hash_mismatch"}
                previous = digest
            return {"valid": True, "count": len(rows), "head": previous}
        except Exception:
            return {"valid": False, "count": 0, "reason": "ledger_verification_error"}
