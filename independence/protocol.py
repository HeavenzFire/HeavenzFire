"""Sovereign packet protocol, cryptographic coordinator identity, and local ledger.

Coordinator identity uses HMAC-SHA256 with per-key secrets injected from an
external protected secret store. This is symmetric authentication, not public-key
signatures or non-repudiation. The ledger is single-host SQLite, not consensus.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import sqlite3
import threading
import time
from dataclasses import dataclass, field, replace
from enum import Enum
from pathlib import Path
from typing import Any, Callable, Iterable, Mapping


GENESIS_HASH = "0" * 64
PROOF_DOMAIN = "heavenzfire.coordinator-proof.v1"


class LedgerError(ValueError):
    """Base class for malformed packets and ledger contract violations."""


class AuthorizationError(LedgerError):
    """The coordinator credential is absent, invalid, expired, or revoked."""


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
        return json.dumps(value, sort_keys=True, separators=(",", ":"),
                          ensure_ascii=False, allow_nan=False)
    except (TypeError, ValueError) as exc:
        raise LedgerError(f"value is not canonical JSON: {exc}") from exc


def _nonempty(value: Any, field_name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise LedgerError(f"{field_name} must be a non-empty string")
    return value


def payload_digest(payload: Mapping[str, Any]) -> str:
    if not isinstance(payload, Mapping):
        raise LedgerError("payload must be a JSON object")
    return hashlib.sha256(_canonical_json(payload).encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class CoordinatorKey:
    key_id: str
    coordinator_id: str
    secret: bytes = field(repr=False, compare=False)
    not_before: int = 0
    not_after: int | None = None
    revoked_at: int | None = None

    def __post_init__(self) -> None:
        _nonempty(self.key_id, "key_id")
        _nonempty(self.coordinator_id, "coordinator_id")
        if not isinstance(self.secret, bytes) or len(self.secret) < 32:
            raise LedgerError("coordinator HMAC secret must be at least 32 bytes")
        for name in ("not_before", "not_after", "revoked_at"):
            value = getattr(self, name)
            if value is not None and (isinstance(value, bool) or not isinstance(value, int) or value < 0):
                raise LedgerError(f"{name} must be a non-negative integer or None")
        if self.not_after is not None and self.not_after < self.not_before:
            raise LedgerError("key not_after precedes not_before")


@dataclass(frozen=True)
class CoordinatorProof:
    coordinator_id: str
    key_id: str
    message_id: str
    idempotency_key: str
    packet_sha256: str
    issued_at: int
    expires_at: int
    nonce: str
    mac_sha256: str

    def unsigned_dict(self) -> dict[str, Any]:
        return {
            "domain": PROOF_DOMAIN,
            "coordinator_id": self.coordinator_id,
            "key_id": self.key_id,
            "message_id": self.message_id,
            "idempotency_key": self.idempotency_key,
            "packet_sha256": self.packet_sha256,
            "issued_at": self.issued_at,
            "expires_at": self.expires_at,
            "nonce": self.nonce,
        }

    def to_dict(self) -> dict[str, Any]:
        value = self.unsigned_dict()
        value["mac_sha256"] = self.mac_sha256
        return value

    @classmethod
    def from_dict(cls, value: Mapping[str, Any]) -> "CoordinatorProof":
        required = {"domain", "coordinator_id", "key_id", "message_id",
                    "idempotency_key", "packet_sha256", "issued_at", "expires_at", "nonce",
                    "mac_sha256"}
        if not isinstance(value, Mapping) or set(value) != required:
            raise AuthorizationError("coordinator proof fields do not match v1")
        if value["domain"] != PROOF_DOMAIN:
            raise AuthorizationError("coordinator proof domain mismatch")
        proof = cls(
            coordinator_id=value["coordinator_id"], key_id=value["key_id"],
            message_id=value["message_id"], idempotency_key=value["idempotency_key"],
            packet_sha256=value["packet_sha256"],
            issued_at=value["issued_at"], expires_at=value["expires_at"],
            nonce=value["nonce"], mac_sha256=value["mac_sha256"],
        )
        proof.validate()
        return proof

    def validate(self) -> None:
        for name in ("coordinator_id", "key_id", "message_id", "idempotency_key", "nonce"):
            _nonempty(getattr(self, name), name)
        if not isinstance(self.packet_sha256, str) or len(self.packet_sha256) != 64:
            raise AuthorizationError("packet_sha256 must be a SHA-256 hex digest")
        try:
            bytes.fromhex(self.packet_sha256)
        except ValueError as exc:
            raise AuthorizationError("packet_sha256 is not hexadecimal") from exc
        for name in ("issued_at", "expires_at"):
            value = getattr(self, name)
            if isinstance(value, bool) or not isinstance(value, int) or value < 0:
                raise AuthorizationError(f"{name} must be a non-negative integer")
        if self.expires_at <= self.issued_at:
            raise AuthorizationError("coordinator proof expiry must follow issue time")
        if not isinstance(self.mac_sha256, str) or len(self.mac_sha256) != 64:
            raise AuthorizationError("coordinator proof MAC must be 64 hexadecimal characters")
        try:
            bytes.fromhex(self.mac_sha256)
        except ValueError as exc:
            raise AuthorizationError("coordinator proof MAC is not hexadecimal") from exc


def issue_coordinator_proof(
    key: CoordinatorKey, *, message_id: str, idempotency_key: str,
    packet_sha256: str, issued_at: int, expires_at: int, nonce: str | None = None,
) -> CoordinatorProof:
    """Create a request-bound HMAC proof; secret material is never serialized."""
    nonce_value = nonce or secrets.token_hex(16)
    unsigned = {
        "domain": PROOF_DOMAIN,
        "coordinator_id": key.coordinator_id,
        "key_id": key.key_id,
        "message_id": _nonempty(message_id, "message_id"),
        "idempotency_key": _nonempty(idempotency_key, "idempotency_key"),
        "packet_sha256": packet_sha256,
        "issued_at": issued_at,
        "expires_at": expires_at,
        "nonce": _nonempty(nonce_value, "nonce"),
    }
    if isinstance(issued_at, bool) or not isinstance(issued_at, int) or issued_at < 0:
        raise AuthorizationError("issued_at must be a non-negative integer")
    if isinstance(expires_at, bool) or not isinstance(expires_at, int) or expires_at <= issued_at:
        raise AuthorizationError("expires_at must be an integer after issued_at")
    mac = hmac.new(key.secret, _canonical_json(unsigned).encode("utf-8"), hashlib.sha256).hexdigest()
    return CoordinatorProof(
        coordinator_id=key.coordinator_id, key_id=key.key_id,
        message_id=message_id, idempotency_key=idempotency_key,
        packet_sha256=packet_sha256,
        issued_at=issued_at, expires_at=expires_at, nonce=nonce_value,
        mac_sha256=mac,
    )


class CoordinatorKeyring:
    """Out-of-band trust store for coordinator HMAC keys.

    Inject secrets from an OS key store or deployment secret manager. Do not
    persist them in SQLite, packet payloads, logs, source control, or evidence.
    Retain retired/revoked key records for historical verification.
    """

    def __init__(self, keys: Iterable[CoordinatorKey], *,
                 max_ttl_seconds: int = 300, clock_skew_seconds: int = 30) -> None:
        if isinstance(max_ttl_seconds, bool) or not isinstance(max_ttl_seconds, int) or max_ttl_seconds < 1:
            raise LedgerError("max_ttl_seconds must be a positive integer")
        if isinstance(clock_skew_seconds, bool) or not isinstance(clock_skew_seconds, int) or clock_skew_seconds < 0:
            raise LedgerError("clock_skew_seconds must be a non-negative integer")
        self.max_ttl_seconds = max_ttl_seconds
        self.clock_skew_seconds = clock_skew_seconds
        self._keys: dict[str, CoordinatorKey] = {}
        self._lock = threading.RLock()
        for key in keys:
            self.add_key(key)

    def add_key(self, key: CoordinatorKey) -> None:
        if not isinstance(key, CoordinatorKey):
            raise LedgerError("keyring accepts CoordinatorKey records only")
        with self._lock:
            if key.key_id in self._keys:
                raise LedgerError("key_id already exists; use a new ID for rotation")
            self._keys[key.key_id] = key

    def revoke_key(self, key_id: str, *, revoked_at: int) -> None:
        with self._lock:
            key = self._keys.get(key_id)
            if key is None:
                raise AuthorizationError("unknown coordinator key")
            if isinstance(revoked_at, bool) or not isinstance(revoked_at, int) or revoked_at < 0:
                raise LedgerError("revoked_at must be a non-negative integer")
            self._keys[key_id] = replace(key, revoked_at=revoked_at)

    def verify(self, proof: CoordinatorProof, *, expected_coordinator_id: str,
               packet: "Packet", now: int | None = None,
               enforce_freshness: bool = True) -> bool:
        if not isinstance(proof, CoordinatorProof):
            raise AuthorizationError("a CoordinatorProof is required")
        proof.validate()
        current = int(time.time()) if now is None else now
        if isinstance(current, bool) or not isinstance(current, int) or current < 0:
            raise AuthorizationError("verification time must be a non-negative integer")
        with self._lock:
            key = self._keys.get(proof.key_id)
        if key is None:
            raise AuthorizationError("unknown coordinator key ID")
        if proof.coordinator_id != expected_coordinator_id or key.coordinator_id != expected_coordinator_id:
            raise AuthorizationError("coordinator identity mismatch")
        if proof.message_id != packet.message_id or proof.idempotency_key != packet.idempotency_key:
            raise AuthorizationError("coordinator proof is not bound to this packet")
        actual_packet_hash = hashlib.sha256(packet.canonical_bytes()).hexdigest()
        if proof.packet_sha256 != actual_packet_hash:
            raise AuthorizationError("coordinator proof packet digest mismatch")
        if proof.expires_at - proof.issued_at > self.max_ttl_seconds:
            raise AuthorizationError("coordinator proof lifetime exceeds policy")
        if proof.issued_at < key.not_before or (key.not_after is not None and proof.issued_at > key.not_after):
            raise AuthorizationError("proof was issued outside key validity")
        if key.revoked_at is not None and proof.issued_at >= key.revoked_at:
            raise AuthorizationError("coordinator key was revoked before proof issuance")
        expected = hmac.new(
            key.secret, _canonical_json(proof.unsigned_dict()).encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(expected, proof.mac_sha256):
            raise AuthorizationError("coordinator proof MAC verification failed")
        if enforce_freshness:
            skew = self.clock_skew_seconds
            if proof.issued_at > current + skew:
                raise AuthorizationError("coordinator proof issued in the future")
            if proof.expires_at < current - skew:
                raise AuthorizationError("coordinator proof expired")
            if key.not_before > current or (key.not_after is not None and current > key.not_after):
                raise AuthorizationError("coordinator key is outside its active validity window")
            if key.revoked_at is not None and current >= key.revoked_at:
                raise AuthorizationError("coordinator key is revoked")
        return True


@dataclass(frozen=True, order=True)
class LogicalTimestamp:
    counter: int
    node_id: str

    def __post_init__(self) -> None:
        if isinstance(self.counter, bool) or not isinstance(self.counter, int) or self.counter < 1:
            raise LedgerError("logical clock counter must be a positive integer")
        _nonempty(self.node_id, "logical clock node_id")


class LogicalClock:
    """Thread-safe Lamport logical clock for one producer identity."""

    def __init__(self, node_id: str, initial: int = 0) -> None:
        _nonempty(node_id, "node_id")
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
    def build(cls, *, message_id: str, producer_id: str, schema_id: str,
              schema_version: int, parents: Iterable[str], clock: LogicalTimestamp,
              payload: Mapping[str, Any], auth_context_ref: str,
              idempotency_key: str, side_effect: SideEffectClass) -> "Packet":
        if not isinstance(payload, Mapping):
            raise LedgerError("payload must be a JSON object")
        frozen_payload = json.loads(_canonical_json(payload))
        result = cls(
            message_id=message_id, producer_id=producer_id, schema_id=schema_id,
            schema_version=schema_version, parents=tuple(parents), clock=clock,
            payload=frozen_payload, payload_sha256=payload_digest(frozen_payload),
            auth_context_ref=auth_context_ref, idempotency_key=idempotency_key,
            side_effect=side_effect,
        )
        result.validate()
        return result

    def validate(self) -> None:
        for field_name in ("message_id", "producer_id", "schema_id", "auth_context_ref", "idempotency_key"):
            _nonempty(getattr(self, field_name), field_name)
        if isinstance(self.schema_version, bool) or not isinstance(self.schema_version, int) or self.schema_version < 1:
            raise LedgerError("schema_version must be a positive integer")
        if not isinstance(self.clock, LogicalTimestamp) or self.clock.node_id != self.producer_id:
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
        if payload_digest(self.payload) != self.payload_sha256:
            raise LedgerError("payload digest mismatch")

    def to_dict(self) -> dict[str, Any]:
        self.validate()
        return {
            "message_id": self.message_id, "producer_id": self.producer_id,
            "schema_id": self.schema_id, "schema_version": self.schema_version,
            "parents": list(self.parents),
            "clock": {"counter": self.clock.counter, "node_id": self.clock.node_id},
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
        required = {"message_id", "producer_id", "schema_id", "schema_version",
                    "parents", "clock", "payload", "payload_sha256",
                    "auth_context_ref", "idempotency_key", "side_effect"}
        if not isinstance(value, Mapping) or set(value) != required:
            raise LedgerError("packet fields do not match protocol v1")
        clock_value = value["clock"]
        if not isinstance(clock_value, Mapping) or set(clock_value) != {"counter", "node_id"}:
            raise LedgerError("clock must contain exactly counter and node_id")
        try:
            side_effect = SideEffectClass(value["side_effect"])
        except (TypeError, ValueError) as exc:
            raise LedgerError("unknown side-effect class") from exc
        packet = cls(
            message_id=value["message_id"], producer_id=value["producer_id"],
            schema_id=value["schema_id"], schema_version=value["schema_version"],
            parents=tuple(value["parents"]),
            clock=LogicalTimestamp(clock_value["counter"], clock_value["node_id"]),
            payload=value["payload"], payload_sha256=value["payload_sha256"],
            auth_context_ref=value["auth_context_ref"],
            idempotency_key=value["idempotency_key"], side_effect=side_effect,
        )
        packet.validate()
        return packet


@dataclass(frozen=True)
class LedgerEntry:
    sequence: int
    packet: Packet
    previous_hash: str
    entry_hash: str
    coordinator_proof: CoordinatorProof | None = None
    entry_version: int = 1


class Ledger:
    """Coordinator-authenticated, SQLite-backed append-only event ledger.

    SQLite BEGIN IMMEDIATE serializes local writers. HMAC proof verification and
    nonce consumption occur within the same transaction. This is not consensus.
    """

    def __init__(self, path: str | Path, *, coordinator_id: str,
                 keyring: CoordinatorKeyring) -> None:
        _nonempty(coordinator_id, "coordinator_id")
        if not isinstance(keyring, CoordinatorKeyring):
            raise LedgerError("a CoordinatorKeyring is required")
        self.coordinator_id = coordinator_id
        self.keyring = keyring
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
        columns = {row[1] for row in self._connection.execute("PRAGMA table_info(ledger_entries)")}
        if "entry_version" not in columns:
            self._connection.execute("ALTER TABLE ledger_entries ADD COLUMN entry_version INTEGER NOT NULL DEFAULT 1")
        if "coordinator_proof_json" not in columns:
            self._connection.execute("ALTER TABLE ledger_entries ADD COLUMN coordinator_proof_json TEXT")
        self._connection.execute(
            "CREATE INDEX IF NOT EXISTS ledger_producer_clock ON ledger_entries(producer_id, logical_counter)"
        )
        self._connection.execute(
            """
            CREATE TABLE IF NOT EXISTS coordinator_nonces (
                key_id TEXT NOT NULL,
                nonce TEXT NOT NULL,
                message_id TEXT NOT NULL,
                used_at INTEGER NOT NULL,
                PRIMARY KEY(key_id, nonce)
            )
            """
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
            row = self._require_open().execute("SELECT COUNT(*) FROM ledger_entries").fetchone()
            return int(row[0])

    @staticmethod
    def _entry_hash(previous_hash: str, packet_bytes: bytes,
                    proof_bytes: bytes | None = None, *, entry_version: int = 1) -> str:
        if entry_version == 1:
            return hashlib.sha256(previous_hash.encode("ascii") + b"\n" + packet_bytes).hexdigest()
        if entry_version != 2 or proof_bytes is None:
            raise LedgerError("unsupported ledger entry version")
        material = (b"heavenzfire.ledger-entry.v2\n" + previous_hash.encode("ascii")
                    + b"\n" + packet_bytes + b"\n" + proof_bytes)
        return hashlib.sha256(material).hexdigest()

    @staticmethod
    def _entry_from_row(row: tuple[Any, ...]) -> LedgerEntry:
        sequence, packet_json, previous_hash, entry_hash, entry_version, proof_json = row
        packet = Packet.from_dict(json.loads(packet_json))
        proof = CoordinatorProof.from_dict(json.loads(proof_json)) if proof_json else None
        return LedgerEntry(sequence, packet, previous_hash, entry_hash, proof, entry_version)

    def _nonce_index_matches(self, connection: sqlite3.Connection) -> bool:
        expected: set[tuple[str, str]] = set()
        rows = connection.execute(
            "SELECT coordinator_proof_json FROM ledger_entries WHERE entry_version = 2"
        ).fetchall()
        for (proof_json,) in rows:
            if proof_json is None:
                return False
            proof = CoordinatorProof.from_dict(json.loads(proof_json))
            expected.add((proof.key_id, proof.nonce))
        actual = set(connection.execute("SELECT key_id, nonce FROM coordinator_nonces").fetchall())
        return actual == expected

    def append(self, packet: Packet, *, actor_id: str,
               coordinator_proof: CoordinatorProof,
               now: int | None = None,
               failpoint: Callable[[LedgerEntry], None] | None = None) -> LedgerEntry:
        if actor_id != self.coordinator_id:
            raise AuthorizationError("actor assertion does not match configured coordinator")
        if not isinstance(packet, Packet):
            raise LedgerError("append requires a Packet")
        packet.validate()
        current = int(time.time()) if now is None else now
        self.keyring.verify(
            coordinator_proof, expected_coordinator_id=self.coordinator_id,
            packet=packet, now=current, enforce_freshness=True,
        )
        packet_json = packet.canonical_bytes().decode("utf-8")
        proof_json = _canonical_json(coordinator_proof.to_dict())
        proof_bytes = proof_json.encode("utf-8")

        with self._lock:
            connection = self._require_open()
            connection.execute("BEGIN IMMEDIATE")
            try:
                if not self._nonce_index_matches(connection):
                    raise IntegrityError("coordinator nonce index does not match committed proofs")

                by_message = connection.execute(
                    "SELECT sequence, packet_json, previous_hash, entry_hash, entry_version, coordinator_proof_json "
                    "FROM ledger_entries WHERE message_id = ?", (packet.message_id,),
                ).fetchone()
                by_idempotency = connection.execute(
                    "SELECT sequence, packet_json, previous_hash, entry_hash, entry_version, coordinator_proof_json "
                    "FROM ledger_entries WHERE idempotency_key = ?", (packet.idempotency_key,),
                ).fetchone()
                existing = by_message or by_idempotency
                if existing is not None:
                    if (by_message is None or by_idempotency is None
                            or by_message[0] != by_idempotency[0]
                            or existing[1] != packet_json):
                        raise DuplicatePacketError("message ID or idempotency key reused with different content")
                    result = self._entry_from_row(existing)
                    connection.execute("ROLLBACK")
                    return result

                for parent in packet.parents:
                    found = connection.execute(
                        "SELECT 1 FROM ledger_entries WHERE message_id = ?", (parent,)
                    ).fetchone()
                    if found is None:
                        raise CausalDependencyError(f"causal parent is not committed: {parent}")

                prior_clock = connection.execute(
                    "SELECT MAX(logical_counter) FROM ledger_entries WHERE producer_id = ?",
                    (packet.producer_id,),
                ).fetchone()[0]
                if prior_clock is not None and packet.clock.counter <= prior_clock:
                    raise LedgerError("producer logical clock must increase monotonically")

                try:
                    connection.execute(
                        "INSERT INTO coordinator_nonces(key_id, nonce, message_id, used_at) VALUES (?, ?, ?, ?)",
                        (coordinator_proof.key_id, coordinator_proof.nonce, packet.message_id, current),
                    )
                except sqlite3.IntegrityError as exc:
                    raise AuthorizationError("coordinator proof nonce was already used") from exc

                last = connection.execute(
                    "SELECT entry_hash FROM ledger_entries ORDER BY sequence DESC LIMIT 1"
                ).fetchone()
                previous_hash = last[0] if last else GENESIS_HASH
                digest = self._entry_hash(previous_hash, packet.canonical_bytes(),
                                          proof_bytes, entry_version=2)
                cursor = connection.execute(
                    """
                    INSERT INTO ledger_entries
                    (message_id, idempotency_key, producer_id, logical_counter,
                     packet_json, previous_hash, entry_hash, entry_version, coordinator_proof_json)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 2, ?)
                    """,
                    (packet.message_id, packet.idempotency_key, packet.producer_id,
                     packet.clock.counter, packet_json, previous_hash, digest, proof_json),
                )
                entry = LedgerEntry(int(cursor.lastrowid), packet, previous_hash,
                                    digest, coordinator_proof, 2)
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
                "SELECT sequence, packet_json, previous_hash, entry_hash, entry_version, coordinator_proof_json "
                "FROM ledger_entries ORDER BY sequence"
            ).fetchall()
            return tuple(self._entry_from_row(row) for row in rows)

    def verify(self) -> bool:
        """Verify chain integrity and all v2 coordinator MACs; v1 is integrity-only."""
        try:
            with self._lock:
                connection = self._require_open()
                rows = connection.execute(
                    "SELECT sequence, message_id, idempotency_key, producer_id, logical_counter, "
                    "packet_json, previous_hash, entry_hash, entry_version, coordinator_proof_json "
                    "FROM ledger_entries ORDER BY sequence"
                ).fetchall()
                previous_hash = GENESIS_HASH
                committed_ids: set[str] = set()
                producer_clocks: dict[str, int] = {}
                used_nonces: set[tuple[str, str]] = set()
                for expected_sequence, row in enumerate(rows, start=1):
                    (sequence, message_id, idempotency_key, producer_id, logical_counter,
                     packet_json, stored_previous, stored_hash, entry_version, proof_json) = row
                    if sequence != expected_sequence or stored_previous != previous_hash:
                        return False
                    packet = Packet.from_dict(json.loads(packet_json))
                    if packet.canonical_bytes().decode("utf-8") != packet_json:
                        return False
                    if (packet.message_id != message_id or packet.idempotency_key != idempotency_key
                            or packet.producer_id != producer_id or packet.clock.counter != logical_counter):
                        return False
                    if any(parent not in committed_ids for parent in packet.parents):
                        return False
                    prior = producer_clocks.get(producer_id, 0)
                    if logical_counter <= prior:
                        return False
                    if entry_version == 1:
                        if proof_json is not None:
                            return False
                        calculated = self._entry_hash(previous_hash, packet.canonical_bytes(), entry_version=1)
                    elif entry_version == 2:
                        if proof_json is None:
                            return False
                        proof = CoordinatorProof.from_dict(json.loads(proof_json))
                        proof_bytes = _canonical_json(proof.to_dict()).encode("utf-8")
                        if proof_bytes.decode("utf-8") != proof_json:
                            return False
                        self.keyring.verify(
                            proof, expected_coordinator_id=self.coordinator_id,
                            packet=packet, now=proof.issued_at, enforce_freshness=False,
                        )
                        nonce_key = (proof.key_id, proof.nonce)
                        if nonce_key in used_nonces:
                            return False
                        used_nonces.add(nonce_key)
                        calculated = self._entry_hash(previous_hash, packet.canonical_bytes(),
                                                      proof_bytes, entry_version=2)
                    else:
                        return False
                    if calculated != stored_hash:
                        return False
                    committed_ids.add(message_id)
                    producer_clocks[producer_id] = logical_counter
                    previous_hash = stored_hash
                if not self._nonce_index_matches(connection):
                    return False
                return True
        except (LedgerError, sqlite3.Error, TypeError, ValueError, KeyError):
            return False

    def verify_coordinator_authentication(self) -> bool:
        """True only when every committed entry has a valid v2 coordinator proof."""
        if not self.verify():
            return False
        with self._lock:
            row = self._require_open().execute(
                "SELECT COUNT(*) FROM ledger_entries WHERE entry_version != 2 OR coordinator_proof_json IS NULL"
            ).fetchone()
            return int(row[0]) == 0
