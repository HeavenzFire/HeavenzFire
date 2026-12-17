"""Fail-closed, file-backed reload of versioned Node Ed25519 trust snapshots.

The snapshot file is public-key material, not a trust root by itself. Protect its
parent directory and publisher process. This loader detects corruption, stale
snapshots, and in-process generation rollback; durable anti-rollback across
process restarts requires an independently protected generation anchor.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import stat
import threading
import time
from pathlib import Path
from typing import Callable

from .ed25519_principal_verifier import Ed25519PrincipalVerifier

_MAX_SAFE_INTEGER = (1 << 53) - 1
_MAX_SNAPSHOT_BYTES = 1_048_576
_SHA256 = set("0123456789abcdef")


def _reject_duplicate_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("snapshot_duplicate_json_key")
        result[key] = value
    return result


def _canonical_json(value: object) -> bytes:
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"),
        ensure_ascii=False, allow_nan=False,
    ).encode("utf-8")


def _read_snapshot_file(path: Path) -> bytes:
    if not hasattr(os, "O_NOFOLLOW") or os.open not in os.supports_dir_fd:
        raise RuntimeError("snapshot_secure_open_unsupported")
    if not path.is_absolute() or not path.name:
        raise ValueError("snapshot_path_must_be_absolute")
    # Walk directories with openat-style dir_fd operations and O_NOFOLLOW so
    # parent-directory symlink swaps cannot redirect the final read.
    directory_flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0)
    directory_fd = os.open(path.anchor, directory_flags)
    try:
        for part in path.parts[1:-1]:
            next_fd = os.open(part, directory_flags, dir_fd=directory_fd)
            os.close(directory_fd)
            directory_fd = next_fd
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
        fd = os.open(path.name, flags, dir_fd=directory_fd)
        try:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_size > _MAX_SNAPSHOT_BYTES:
                raise ValueError("snapshot_file_not_bounded_regular_file")
            chunks = []
            total = 0
            while True:
                chunk = os.read(fd, min(65536, _MAX_SNAPSHOT_BYTES + 1 - total))
                if not chunk:
                    break
                chunks.append(chunk)
                total += len(chunk)
                if total > _MAX_SNAPSHOT_BYTES:
                    raise ValueError("snapshot_file_too_large")
            return b"".join(chunks)
        finally:
            os.close(fd)
    finally:
        os.close(directory_fd)

class ReloadingEd25519PrincipalVerifier:
    """Refresh the verifier from disk before each authorization check.

    A bad, stale, or rolled-back on-disk snapshot makes verification fail closed.
    A newer valid generation atomically replaces the in-memory verifier.
    """

    def __init__(
        self,
        path: str | Path,
        *,
        now_ms: Callable[[], int] | None = None,
        max_age_ms: int = 60_000,
        max_future_skew_ms: int = 5_000,
        minimum_generation: int = 1,
    ) -> None:
        self._path = Path(path)
        if not self._path.is_absolute():
            raise ValueError("snapshot_path_must_be_absolute")
        if type(max_age_ms) is not int or max_age_ms <= 0:
            raise ValueError("snapshot_max_age_invalid")
        if type(max_future_skew_ms) is not int or max_future_skew_ms < 0:
            raise ValueError("snapshot_future_skew_invalid")
        if type(minimum_generation) is not int or not 1 <= minimum_generation <= _MAX_SAFE_INTEGER:
            raise ValueError("snapshot_minimum_generation_invalid")
        if now_ms is not None and not callable(now_ms):
            raise TypeError("clock_invalid")
        self._now_ms = now_ms or (lambda: int(time.time() * 1000))
        self._max_age_ms = max_age_ms
        self._max_future_skew_ms = max_future_skew_ms
        self._minimum_generation = minimum_generation
        self._lock = threading.RLock()
        self._verifier: Ed25519PrincipalVerifier | None = None
        self._generation = 0
        self._snapshot_digest: str | None = None
        self.reload()

    @property
    def generation(self) -> int:
        with self._lock:
            return self._generation

    @property
    def snapshot_digest(self) -> str | None:
        with self._lock:
            return self._snapshot_digest

    def _load_candidate(self):
        raw = _read_snapshot_file(self._path)
        try:
            snapshot = json.loads(
                raw.decode("utf-8"), object_pairs_hook=_reject_duplicate_pairs,
                parse_constant=lambda _value: (_ for _ in ()).throw(ValueError("snapshot_non_finite_number")),
            )
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError("snapshot_json_invalid") from exc
        if not isinstance(snapshot, dict) or set(snapshot) != {
            "schemaVersion", "generation", "createdAt", "entries", "entriesSha256"
        }:
            raise ValueError("snapshot_envelope_malformed")
        generation, created_at = snapshot["generation"], snapshot["createdAt"]
        now = self._now_ms()
        if (snapshot["schemaVersion"] != 1 or type(snapshot["schemaVersion"]) is not int
                or type(generation) is not int or not self._minimum_generation <= generation <= _MAX_SAFE_INTEGER
                or type(created_at) is not int or not 0 <= created_at <= _MAX_SAFE_INTEGER
                or type(now) is not int or not 0 <= now <= _MAX_SAFE_INTEGER):
            raise ValueError("snapshot_metadata_invalid")
        if created_at > now + self._max_future_skew_ms or now - created_at > self._max_age_ms:
            raise ValueError("snapshot_stale_or_future")
        entries = snapshot["entries"]
        digest = snapshot["entriesSha256"]
        if not isinstance(entries, list) or not entries or not isinstance(digest, str) or len(digest) != 64 or not set(digest) <= _SHA256:
            raise ValueError("snapshot_entries_malformed")
        actual = hashlib.sha256(_canonical_json(entries)).hexdigest()
        if not hmac.compare_digest(actual, digest):
            raise ValueError("snapshot_integrity_mismatch")
        verifier = Ed25519PrincipalVerifier(entries, now_ms=self._now_ms)
        envelope_digest = hashlib.sha256(_canonical_json(snapshot)).hexdigest()
        return generation, envelope_digest, verifier

    def reload(self) -> int:
        """Load a valid snapshot, accepting only a strictly newer generation."""
        with self._lock:
            generation, digest, verifier = self._load_candidate()
            if generation < self._generation:
                raise ValueError("snapshot_generation_rollback")
            if generation == self._generation:
                if digest != self._snapshot_digest:
                    raise ValueError("snapshot_generation_reused")
                return self._generation
            self._verifier = verifier
            self._generation = generation
            self._snapshot_digest = digest
            return generation

    def verify(self, principal_id: str, key_id: str, payload: bytes, signature: bytes) -> bool:
        with self._lock:
            try:
                self.reload()
            except Exception:
                return False
            if self._verifier is None:
                return False
            return self._verifier.verify(principal_id, key_id, payload, signature)
