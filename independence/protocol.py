"""Sovereign packet protocol, logical clock, and coordinator-owned ledger.

This module uses only Python's standard library. The ledger is a local SQLite
transactional append-only log; it is not a distributed consensus protocol.
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
import threading
from dataclasses import dataclass
from enum import Enum
from pathlib import Path
from typing import Any, Callable, Iterable, Mapping


GENESIS_HASH = "0" * 64


class LedgerError(ValueError):
    """Base class for malformed packets and ledger contract violations."""


class AuthorizationError(LedgerError):
    """The caller is not the configured commit coordinator."""


class DuplicatePacketError(LedgerError):
    """A message ID or idempotency key was reused with different content."""


class CausalDependencyError(LedgerError):
    """A packet references a causal parent that is not committed."""


class IntegrityError(LedgerError):
    """Stored ledger data does not match its hash-chain contract."""


class SideEffectClass(str, Enum):
    READ_ONLY = "read_only"
    REVERSIBLE = "reversible"
    IRREVERSIBLE = "irreversible"


def _canonical_json(value: Any) -> str:
    try:
        return json.dumps(
            value,
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
            allow_nan=False,
        )
    except (TypeError, ValueError) as exc:
        raise LedgerError(f"value is not canonical JSON: {exc}") from exc


def payload_digest(payload: Mapping[str, Any]) -> str:
    if not isinstance(payload, Mapping):
        raise LedgerError("payload must be a JSON object")
    encoded = _canonical_json(payload).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


@dataclass(frozen=True, order=True)
class LogicalTimestamp:
    counter: int
    node_id: str

    def __post_init__(self) -> None:
        if isinstance(self.counter, bool) or not isinstance(self.counter, int) or self.counter < 1:
            raise LedgerError("logical clock counter must be a positive integer")
        if not isinstance(self.node_id, str) or not self.node_id.strip():
            raise LedgerError("logical clock node_id must be non-empty")


class LogicalClock:
    """Thread-safe Lamport logical clock for one producer identity."""

    def __init__(self, node_id: str, initial: int = 0) -> None:
        if not isinstance(node_id, str) or not node_id.strip():
            raise LedgerError("node_id must be non-empty")
        if isinstance(initial, bool) or not isinstance(initial, int) or initial < 0:
            raise LedgerError("initial counter must be a non-negative integer")
        self.node_id = node_id
        self._counter = initial
        self._lock = threading.Lock()

    def tick(self) -> LogicalTimestamp:
        with self._lock:
            self._counter += 1
            return LogicalTimestamp(self._counter, self.node_id)

    def observe(self, remote: LogicalTimestamp) -> LogicalTimestamp:
        if not isinstance(remote, LogicalTimestamp):
            raise LedgerError("remote must be a LogicalTimestamp")
        with self._lock:
            self._counter = max(self._counter, remote.counter) + 1
            return LogicalTimestamp(self._counter, self.node_id)


@dataclass(frozen=True)
class Packet:
    message_id: str
    producer_id: str
    schema_id: str
    schema_version: int
    parents: tuple[str, ...]
    clock: LogicalTimestamp
    payload: Mapping[str, Any]
    payload_sha256: str
    auth_context_ref: str
    idempotency_key: str
    side_effect: SideEffectClass

    @classmethod
    def build(
        cls,
        *,
        message_id: str,
        producer_id: str,
        schema_id: str,
        schema_version: int,
        parents: Iterable[str],
        clock: LogicalTimestamp,
        payload: Mapping[str, Any],
        auth_context_ref: str,
        idempotency_key: str,
        side_effect: SideEffectClass,
    ) -> "Packet":
        if not isinstance(payload, Mapping):
            raise LedgerError("payload must be a JSON object")
        # Copy through JSON to detach caller-owned mutable objects and validate
        # the complete payload before the packet is constructed.
        frozen_payload = json.loads(_canonical_json(payload))
        result = cls(
            message_id=message_id,
            producer_id=producer_id,
            schema_id=schema_id,
            schema_version=schema_version,
            parents=tuple(parents),
            clock=clock,
            payload=frozen_payload,
            payload_sha256=payload_digest(frozen_payload),
            auth_context_ref=auth_context_ref,
            idempotency_key=idempotency_key,
            side_effect=side_effect,
        )
        result.validate()
        return result

    def validate(self) -> None:
        for field_name in (
            "message_id", "producer_id", "schema_id",
            "auth_context_ref", "idempotency_key",
        ):
            value = getattr(self, field_name)
            if not isinstance(value, str) or not value.strip():
                raise LedgerError(f"{field_name} must be a non-empty string")
        if isinstance(self.schema_version, bool) or not isinstance(self.schema_version, int) or self.schema_version < 1:
            raise LedgerError("schema_version must be a positive integer")
        if not isinstance(self.clock, LogicalTimestamp):
            raise LedgerError("clock must be a LogicalTimestamp")
        if self.clock.node_id != self.producer_id:
            raise LedgerError("clock node_id must match producer_id")
        if not isinstance(self.parents, tuple):
            raise LedgerError("parents must be a tuple")
        if any(not isinstance(parent, str) or not parent.strip() for parent in self.parents):
            raise LedgerError("parent IDs must be non-empty strings")
        if len(set(self.parents)) != len(self.parents):
            raise LedgerError("duplicate causal parents are not allowed")
        if self.message_id in self.parents:
            raise LedgerError("a packet cannot be its own causal parent")
        if not isinstance(self.side_effect, SideEffectClass):
            raise LedgerError("side_effect must be a SideEffectClass")
        if not isinstance(self.payload, Mapping):
            raise LedgerError("payload must be a JSON object")
        actual = payload_digest(self.payload)
        if actual != self.payload_sha256:
            raise LedgerError("payload digest mismatch")

    def to_dict(self) -> dict[str, Any]:
        self.validate()
        return {
            "message_id": self.message_id,
            "producer_id": self.producer_id,
            "schema_id": self.schema_id,
            "schema_version": self.schema_version,
            "parents": list(self.parents),
            "clock": {
                "counter": self.clock.counter,
                "node_id": self.clock.node_id,
            },
            "payload": json.loads(_canonical_json(self.payload)),
            "payload_sha256": self.payload_sha256,
            "auth_context_ref": self.auth_context_ref,
            "idempotency_key": self.idempotency_key,
            "side_effect": self.side_effect.value,
        }

    def canonical_bytes(self) -> bytes:
        return _canonical_json(self.to_dict()).encode("utf-8")

    @classmethod
    def from_dict(cls, value: Mapping[str, Any]) -> "Packet":
        if not isinstance(value, Mapping):
            raise LedgerError("packet representation must be an object")
        required = {
            "message_id", "producer_id", "schema_id", "schema_version",
            "parents", "clock", "payload", "payload_sha256",
            "auth_context_ref", "idempotency_key", "side_effect",
        }
        if set(value) != required:
            raise LedgerError("packet fields do not match protocol v1")
        clock_value = value["clock"]
        if not isinstance(clock_value, Mapping) or set(clock_value) != {"counter", "node_id"}:
            raise LedgerError("clock must contain exactly counter and node_id")
        try:
            side_effect = SideEffectClass(value["side_effect"])
        except (TypeError, ValueError) as exc:
            raise LedgerError("unknown side-effect class") from exc
        packet = cls(
            message_id=value["message_id"],
            producer_id=value["producer_id"],
            schema_id=value["schema_id"],
            schema_version=value["schema_version"],
            parents=tuple(value["parents"]),
            clock=LogicalTimestamp(clock_value["counter"], clock_value["node_id"]),
            payload=value["payload"],
            payload_sha256=value["payload_sha256"],
            auth_context_ref=value["auth_context_ref"],
            idempotency_key=value["idempotency_key"],
            side_effect=side_effect,
        )
        packet.validate()
        return packet


@dataclass(frozen=True)
class LedgerEntry:
    sequence: int
    packet: Packet
    previous_hash: str
    entry_hash: str


class Ledger:
    """Coordinator-gated, SQLite-backed append-only event ledger.

    SQLite BEGIN IMMEDIATE serializes writers and makes each append atomic.
    This is a single-host durable ledger, not a multi-host consensus mechanism.
    """

    def __init__(self, path: str | Path, *, coordinator_id: str) -> None:
        if not isinstance(coordinator_id, str) or not coordinator_id.strip():
            raise LedgerError("coordinator_id must be non-empty")
        self.coordinator_id = coordinator_id
        self.path = str(path)
        self._lock = threading.RLock()
        self._connection = sqlite3.connect(
            self.path, timeout=30.0, isolation_level=None, check_same_thread=False
        )
        self._connection.execute("PRAGMA foreign_keys = ON")
        self._connection.execute("PRAGMA journal_mode = WAL")
        self._connection.execute("PRAGMA synchronous = FULL")
        self._connection.execute(
            """
            CREATE TABLE IF NOT EXISTS ledger_entries (
                sequence INTEGER PRIMARY KEY AUTOINCREMENT,
                message_id TEXT NOT NULL UNIQUE,
                idempotency_key TEXT NOT NULL UNIQUE,
                producer_id TEXT NOT NULL,
                logical_counter INTEGER NOT NULL,
                packet_json TEXT NOT NULL,
                previous_hash TEXT NOT NULL,
                entry_hash TEXT NOT NULL
            )
            """
        )
        self._connection.execute(
            "CREATE INDEX IF NOT EXISTS ledger_producer_clock "
            "ON ledger_entries(producer_id, logical_counter)"
        )

    def close(self) -> None:
        with self._lock:
            if self._connection is not None:
                self._connection.close()
                self._connection = None

    def _require_open(self) -> sqlite3.Connection:
        if self._connection is None:
            raise LedgerError("ledger is closed")
        return self._connection

    def count(self) -> int:
        with self._lock:
            row = self._require_open().execute(
                "SELECT COUNT(*) FROM ledger_entries"
            ).fetchone()
            return int(row[0])

    @staticmethod
    def _entry_hash(previous_hash: str, packet_bytes: bytes) -> str:
        return hashlib.sha256(
            previous_hash.encode("ascii") + b"\n" + packet_bytes
        ).hexdigest()

    def append(
        self,
        packet: Packet,
        *,
        actor_id: str,
        failpoint: Callable[[LedgerEntry], None] | None = None,
    ) -> LedgerEntry:
        if actor_id != self.coordinator_id:
            raise AuthorizationError("only the configured coordinator may commit")
        if not isinstance(packet, Packet):
            raise LedgerError("append requires a Packet")
        packet.validate()
        packet_json = packet.canonical_bytes().decode("utf-8")

        with self._lock:
            connection = self._require_open()
            connection.execute("BEGIN IMMEDIATE")
            try:
                by_message = connection.execute(
                    "SELECT sequence, packet_json, previous_hash, entry_hash "
                    "FROM ledger_entries WHERE message_id = ?",
                    (packet.message_id,),
                ).fetchone()
                by_idempotency = connection.execute(
                    "SELECT sequence, packet_json, previous_hash, entry_hash "
                    "FROM ledger_entries WHERE idempotency_key = ?",
                    (packet.idempotency_key,),
                ).fetchone()

                existing = by_message or by_idempotency
                if existing is not None:
                    if (by_message is None or by_idempotency is None
                            or by_message[0] != by_idempotency[0]
                            or existing[1] != packet_json):
                        raise DuplicatePacketError(
                            "message ID or idempotency key reused with different content"
                        )
                    result = LedgerEntry(
                        sequence=existing[0],
                        packet=Packet.from_dict(json.loads(existing[1])),
                        previous_hash=existing[2],
                        entry_hash=existing[3],
                    )
                    connection.execute("ROLLBACK")
                    return result

                for parent in packet.parents:
                    found = connection.execute(
                        "SELECT 1 FROM ledger_entries WHERE message_id = ?",
                        (parent,),
                    ).fetchone()
                    if found is None:
                        raise CausalDependencyError(
                            f"causal parent is not committed: {parent}"
                        )

                prior_clock = connection.execute(
                    "SELECT MAX(logical_counter) FROM ledger_entries WHERE producer_id = ?",
                    (packet.producer_id,),
                ).fetchone()[0]
                if prior_clock is not None and packet.clock.counter <= prior_clock:
                    raise LedgerError("producer logical clock must increase monotonically")

                last = connection.execute(
                    "SELECT entry_hash FROM ledger_entries ORDER BY sequence DESC LIMIT 1"
                ).fetchone()
                previous_hash = last[0] if last else GENESIS_HASH
                digest = self._entry_hash(previous_hash, packet.canonical_bytes())
                cursor = connection.execute(
                    """
                    INSERT INTO ledger_entries
                    (message_id, idempotency_key, producer_id, logical_counter,
                     packet_json, previous_hash, entry_hash)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        packet.message_id, packet.idempotency_key,
                        packet.producer_id, packet.clock.counter, packet_json,
                        previous_hash, digest,
                    ),
                )
                entry = LedgerEntry(
                    sequence=int(cursor.lastrowid),
                    packet=packet,
                    previous_hash=previous_hash,
                    entry_hash=digest,
                )
                if failpoint is not None:
                    failpoint(entry)
                connection.execute("COMMIT")
                return entry
            except Exception:
                if connection.in_transaction:
                    connection.execute("ROLLBACK")
                raise

    def entries(self) -> tuple[LedgerEntry, ...]:
        with self._lock:
            rows = self._require_open().execute(
                "SELECT sequence, packet_json, previous_hash, entry_hash "
                "FROM ledger_entries ORDER BY sequence"
            ).fetchall()
            return tuple(
                LedgerEntry(
                    sequence=row[0],
                    packet=Packet.from_dict(json.loads(row[1])),
                    previous_hash=row[2],
                    entry_hash=row[3],
                )
                for row in rows
            )

    def verify(self) -> bool:
        try:
            with self._lock:
                connection = self._require_open()
                rows = connection.execute(
                    "SELECT sequence, message_id, idempotency_key, producer_id, "
                    "logical_counter, packet_json, previous_hash, entry_hash "
                    "FROM ledger_entries ORDER BY sequence"
                ).fetchall()
                previous_hash = GENESIS_HASH
                committed_ids: set[str] = set()
                producer_clocks: dict[str, int] = {}
                for expected_sequence, row in enumerate(rows, start=1):
                    (sequence, message_id, idempotency_key, producer_id,
                     logical_counter, packet_json, stored_previous, stored_hash) = row
                    if sequence != expected_sequence or stored_previous != previous_hash:
                        return False
                    packet = Packet.from_dict(json.loads(packet_json))
                    if packet.canonical_bytes().decode("utf-8") != packet_json:
                        return False
                    if (packet.message_id != message_id
                            or packet.idempotency_key != idempotency_key
                            or packet.producer_id != producer_id
                            or packet.clock.counter != logical_counter):
                        return False
                    if any(parent not in committed_ids for parent in packet.parents):
                        return False
                    prior = producer_clocks.get(producer_id, 0)
                    if logical_counter <= prior:
                        return False
                    calculated = self._entry_hash(previous_hash, packet.canonical_bytes())
                    if calculated != stored_hash:
                        return False
                    committed_ids.add(message_id)
                    producer_clocks[producer_id] = logical_counter
                    previous_hash = stored_hash
                return True
        except (LedgerError, sqlite3.Error, TypeError, ValueError, KeyError):
            return False
