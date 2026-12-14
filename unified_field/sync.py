"""Offline-first, encrypted operation-based CRDT synchronization.

The module is transport-agnostic: callers provide a peer adapter. It never
opens sockets or sends data implicitly. AES-GCM is required for envelopes.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import sqlite3
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
except ImportError:  # fail closed; do not silently downgrade encryption
    AESGCM = None


class SyncError(RuntimeError):
    pass


class AuthenticationError(SyncError):
    pass


@dataclass(frozen=True)
class Operation:
    op_id: str
    actor: str
    counter: int
    key: str
    value: Any
    deleted: bool = False

    def encode(self) -> str:
        if not self.op_id or not self.actor or not self.key or self.counter < 1:
            raise ValueError("operation identity, key and positive counter are required")
        return json.dumps(self.__dict__, sort_keys=True, separators=(",", ":"), allow_nan=False)

    @classmethod
    def decode(cls, raw: str) -> "Operation":
        data = json.loads(raw)
        op = cls(**data)
        op.encode()
        return op


def _rank(op: Operation) -> tuple[int, str, str]:
    # Lamport counter then stable actor/op IDs gives deterministic convergence.
    return (op.counter, op.actor, op.op_id)


class EncryptedEnvelope:
    """AES-256-GCM authenticated encryption; nonce is unique per envelope."""

    AAD = b"HeavenzFire/UnifiedField/sync-envelope/v1"

    @staticmethod
    def seal(plaintext: bytes, key: bytes) -> str:
        if AESGCM is None:
            raise SyncError("cryptography package required; encryption fails closed")
        if not isinstance(key, bytes) or len(key) != 32:
            raise ValueError("encryption key must be exactly 32 bytes")
        nonce = os.urandom(12)
        ciphertext = AESGCM(key).encrypt(nonce, plaintext, EncryptedEnvelope.AAD)
        return base64.urlsafe_b64encode(nonce + ciphertext).decode("ascii")

    @staticmethod
    def open(token: str, key: bytes) -> bytes:
        if AESGCM is None:
            raise SyncError("cryptography package required; encryption fails closed")
        if not isinstance(key, bytes) or len(key) != 32:
            raise ValueError("encryption key must be exactly 32 bytes")
        try:
            raw = base64.urlsafe_b64decode(token.encode("ascii"))
            if len(raw) < 12 + 16:
                raise ValueError("truncated envelope")
            return AESGCM(key).decrypt(raw[:12], raw[12:], EncryptedEnvelope.AAD)
        except Exception as exc:
            raise AuthenticationError("envelope authentication failed") from exc


class PeerTransport(Protocol):
    def pull(self, since: str | None = None) -> list[Operation]: ...
    def push(self, operations: list[Operation]) -> set[str]: ...


class SyncStore:
    """SQLite durable outbox plus per-key LWW register CRDT materialization."""

    def __init__(self, path: str | Path, actor: str, *, clock=time.time):
        if not actor or not isinstance(actor, str):
            raise ValueError("actor must be a non-empty string")
        self.actor, self.clock = actor, clock
        self.db = sqlite3.connect(str(path), timeout=10, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("PRAGMA busy_timeout=10000")
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS operations(
          op_id TEXT PRIMARY KEY, actor TEXT NOT NULL, counter INTEGER NOT NULL,
          key TEXT NOT NULL, value_json TEXT NOT NULL, deleted INTEGER NOT NULL,
          created_at REAL NOT NULL);
        CREATE INDEX IF NOT EXISTS operations_key_rank ON operations(key,counter,actor,op_id);
        CREATE TABLE IF NOT EXISTS peer_ack(
          peer TEXT NOT NULL, op_id TEXT NOT NULL, PRIMARY KEY(peer,op_id));
        CREATE TABLE IF NOT EXISTS metadata(name TEXT PRIMARY KEY,value INTEGER NOT NULL);
        INSERT OR IGNORE INTO metadata(name,value) VALUES('lamport',0);
        """)
        self._rebuild_clock()

    def close(self):
        self.db.close()

    def _rebuild_clock(self):
        max_seen = self.db.execute("SELECT COALESCE(MAX(counter),0) FROM operations").fetchone()[0]
        self.db.execute("UPDATE metadata SET value=MAX(value,?) WHERE name='lamport'", (max_seen,))

    def put(self, key: str, value: Any) -> Operation:
        return self._write(key, value, False)

    def delete(self, key: str) -> Operation:
        return self._write(key, None, True)

    def _write(self, key: str, value: Any, deleted: bool) -> Operation:
        if not isinstance(key, str) or not key:
            raise ValueError("key must be a non-empty string")
        value_json = json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)
        self.db.execute("BEGIN IMMEDIATE")
        try:
            self.db.execute("UPDATE metadata SET value=value+1 WHERE name='lamport'")
            counter = self.db.execute("SELECT value FROM metadata WHERE name='lamport'").fetchone()[0]
            op = Operation(str(uuid.uuid4()), self.actor, counter, key, json.loads(value_json), deleted)
            self._insert(op)
            self.db.execute("COMMIT")
            return op
        except Exception:
            self.db.execute("ROLLBACK")
            raise

    def _insert(self, op: Operation) -> bool:
        raw = json.dumps(op.value, sort_keys=True, separators=(",", ":"), allow_nan=False)
        cur = self.db.execute(
            "INSERT OR IGNORE INTO operations VALUES(?,?,?,?,?,?,?)",
            (op.op_id, op.actor, op.counter, op.key, raw, int(op.deleted), float(self.clock())))
        if cur.rowcount:
            self.db.execute("UPDATE metadata SET value=MAX(value,?) WHERE name='lamport'", (op.counter,))
            return True
        return False

    def merge(self, operations: list[Operation]) -> int:
        inserted = 0
        self.db.execute("BEGIN IMMEDIATE")
        try:
            for op in operations:
                if not isinstance(op, Operation):
                    raise TypeError("merge accepts Operation objects only")
                op.encode()
                inserted += int(self._insert(op))
            self.db.execute("COMMIT")
            return inserted
        except Exception:
            self.db.execute("ROLLBACK")
            raise

    def get(self, key: str) -> Any | None:
        rows = self.db.execute("SELECT * FROM operations WHERE key=?", (key,)).fetchall()
        if not rows:
            return None
        row = max(rows, key=lambda r: (r["counter"], r["actor"], r["op_id"]))
        if row["deleted"]:
            return None
        return json.loads(row["value_json"])

    def snapshot(self) -> dict[str, Any]:
        keys = [r[0] for r in self.db.execute("SELECT DISTINCT key FROM operations ORDER BY key")]
        return {key: self.get(key) for key in keys if self.get(key) is not None}

    def pending(self, peer: str, limit: int = 500) -> list[Operation]:
        if not peer or limit < 1:
            raise ValueError("peer and positive limit required")
        rows = self.db.execute("""
          SELECT o.* FROM operations o LEFT JOIN peer_ack a
          ON a.peer=? AND a.op_id=o.op_id WHERE a.op_id IS NULL
          ORDER BY o.counter,o.actor,o.op_id LIMIT ?
        """, (peer, limit)).fetchall()
        return [Operation(r["op_id"], r["actor"], r["counter"], r["key"],
                          json.loads(r["value_json"]), bool(r["deleted"])) for r in rows]

    def acknowledge(self, peer: str, op_ids: set[str]) -> None:
        if not peer:
            raise ValueError("peer required")
        self.db.executemany("INSERT OR IGNORE INTO peer_ack(peer,op_id) VALUES(?,?)",
                            [(peer, op_id) for op_id in op_ids])

    def export_encrypted(self, operations: list[Operation], key: bytes) -> str:
        body = json.dumps([json.loads(op.encode()) for op in operations],
                          sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
        return EncryptedEnvelope.seal(body, key)

    def import_encrypted(self, token: str, key: bytes) -> int:
        raw = EncryptedEnvelope.open(token, key)
        try:
            payload = json.loads(raw)
            if not isinstance(payload, list) or len(payload) > 10000:
                raise ValueError("invalid operation batch")
            return self.merge([Operation(**item) for item in payload])
        except (TypeError, KeyError, ValueError, json.JSONDecodeError) as exc:
            raise SyncError("invalid decrypted operation batch") from exc

    def sync_once(self, peer_name: str, transport: PeerTransport, *, online: bool) -> dict[str, int | bool]:
        """Pull-before-push; offline mode performs no transport calls."""
        if not online:
            return {"online": False, "pulled": 0, "pushed": 0}
        pulled = transport.pull()
        merged = self.merge(pulled)
        # The peer already has the operations it just supplied; do not echo them back.
        self.acknowledge(peer_name, {op.op_id for op in pulled})
        outgoing = self.pending(peer_name)
        acked = transport.push(outgoing) if outgoing else set()
        self.acknowledge(peer_name, acked)
        return {"online": True, "pulled": merged, "pushed": len(acked)}

    def integrity(self) -> dict[str, int | str]:
        count = self.db.execute("SELECT COUNT(*) FROM operations").fetchone()[0]
        digest = hashlib.sha256()
        for row in self.db.execute("SELECT op_id,actor,counter,key,value_json,deleted FROM operations ORDER BY op_id"):
            digest.update(json.dumps(tuple(row), separators=(",", ":"), ensure_ascii=False).encode())
        return {"operations": count, "sha256": digest.hexdigest()}
