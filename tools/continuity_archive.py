#!/usr/bin/env python3
"""Local encrypted continuity archive prototype.

The archive is local-only. It never stores the encryption key and it refuses
writes unless the existing consent policy gate authorizes the exact request.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
except ImportError as exc:  # pragma: no cover - exercised by dependency/setup failures
    raise RuntimeError(
        "Continuity Archive requires cryptography; install requirements-continuity.txt"
    ) from exc

try:
    from .policy_gate import authorize
except ImportError:  # Support direct execution with tools/ on sys.path.
    from policy_gate import authorize

SCHEMA_VERSION = "1.0"
_RECORD_ID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")


def decode_key(encoded_key: str | None = None) -> bytes:
    """Read a 256-bit AES key from an explicit argument or HF_ARCHIVE_KEY_B64."""
    value = encoded_key if encoded_key is not None else os.environ.get("HF_ARCHIVE_KEY_B64")
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Set HF_ARCHIVE_KEY_B64; keys are never generated or stored implicitly")
    try:
        key = base64.b64decode(value, validate=True)
    except (ValueError, base64.binascii.Error) as exc:
        raise ValueError("HF_ARCHIVE_KEY_B64 must be valid base64") from exc
    if len(key) != 32:
        raise ValueError("Archive key must decode to exactly 32 bytes (AES-256-GCM)")
    return key


def generate_key() -> str:
    """Return a new AES-256 key as base64; caller must store it outside the archive."""
    return base64.b64encode(os.urandom(32)).decode("ascii")


def _canonical(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def _atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=".archive-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass  # Windows ACLs are inherited; operators must secure the archive directory.
    except Exception:
        try:
            os.unlink(temporary)
        except OSError:
            pass
        raise


def _record_path(root: Path, record_id: str) -> Path:
    if not isinstance(record_id, str) or not _RECORD_ID.fullmatch(record_id):
        raise ValueError("record_id must be a canonical UUID")
    records_dir = root / "records"
    if records_dir.is_symlink():
        raise ValueError("archive records directory must not be a symlink")
    return records_dir / f"{record_id}.json"


def store_record(
    root: str | Path,
    policy: Any,
    request: Any,
    plaintext: bytes,
    key: bytes,
) -> dict[str, str]:
    """Encrypt and store bytes only after exact-scope consent authorization."""
    decision = authorize(policy, request)
    if not decision.get("allowed"):
        raise PermissionError(f"archive write denied: {decision.get('reason', 'unknown')}")
    if not isinstance(plaintext, bytes):
        raise TypeError("plaintext must be bytes")
    if not isinstance(key, bytes) or len(key) != 32:
        raise ValueError("key must be exactly 32 bytes")
    record_id = str(uuid.uuid4())
    created_at = datetime.now(timezone.utc).isoformat()
    aad_fields = {
        "schema_version": SCHEMA_VERSION,
        "record_id": record_id,
        "grant_id": decision["grant_id"],
    }
    aad = _canonical(aad_fields)
    nonce = os.urandom(12)
    ciphertext = AESGCM(key).encrypt(nonce, plaintext, aad)
    envelope = {
        **aad_fields,
        "created_at": created_at,
        "nonce_b64": base64.b64encode(nonce).decode("ascii"),
        "ciphertext_b64": base64.b64encode(ciphertext).decode("ascii"),
        "ciphertext_sha256": hashlib.sha256(ciphertext).hexdigest(),
    }
    destination = _record_path(Path(root), record_id)
    _atomic_write(destination, _canonical(envelope) + b"\n")
    return {
        "record_id": record_id,
        "ciphertext_sha256": envelope["ciphertext_sha256"],
        "grant_id": decision["grant_id"],
        "created_at": created_at,
    }


def read_record(root: str | Path, record_id: str, key: bytes) -> bytes:
    """Verify ciphertext digest and AES-GCM authentication before returning data."""
    if not isinstance(key, bytes) or len(key) != 32:
        raise ValueError("key must be exactly 32 bytes")
    path = _record_path(Path(root), record_id)
    if path.is_symlink():
        raise ValueError("archive record path must not be a symlink")
    envelope = json.loads(path.read_text(encoding="utf-8"))
    required = {
        "schema_version", "record_id", "grant_id", "created_at",
        "nonce_b64", "ciphertext_b64", "ciphertext_sha256",
    }
    if not isinstance(envelope, dict) or set(envelope) != required:
        raise ValueError("invalid archive envelope")
    if envelope["schema_version"] != SCHEMA_VERSION or envelope["record_id"] != record_id:
        raise ValueError("archive envelope identity or schema mismatch")
    nonce = base64.b64decode(envelope["nonce_b64"], validate=True)
    ciphertext = base64.b64decode(envelope["ciphertext_b64"], validate=True)
    if len(nonce) != 12:
        raise ValueError("invalid AES-GCM nonce length")
    actual_digest = hashlib.sha256(ciphertext).hexdigest()
    if not hmac.compare_digest(actual_digest, envelope["ciphertext_sha256"]):
        raise ValueError("ciphertext SHA-256 mismatch")
    aad = _canonical({
        "schema_version": envelope["schema_version"],
        "record_id": record_id,
        "grant_id": envelope["grant_id"],
    })
    return AESGCM(key).decrypt(nonce, ciphertext, aad)


def delete_record(root: str | Path, record_id: str, *, confirm: bool = False) -> bool:
    """Delete one encrypted record only after an explicit caller confirmation."""
    if confirm is not True:
        raise PermissionError("set confirm=True to explicitly authorize record deletion")
    path = _record_path(Path(root), record_id)
    if path.is_symlink():
        raise ValueError("archive record path must not be a symlink")
    if not path.exists():
        return False
    path.unlink()
    return True


def verify_archive(root: str | Path, key: bytes) -> dict[str, int]:
    """Decrypt/authenticate every record; returns counts, never record contents."""
    records_dir = Path(root) / "records"
    if records_dir.is_symlink():
        return {"records_checked": 0, "records_valid": 0, "records_failed": 1}
    if not records_dir.exists():
        return {"records_checked": 0, "records_valid": 0, "records_failed": 0}
    checked = valid = 0
    for path in sorted(records_dir.glob("*.json")):
        checked += 1
        try:
            read_record(root, path.stem, key)
            valid += 1
        except Exception:
            continue
    return {
        "records_checked": checked,
        "records_valid": valid,
        "records_failed": checked - valid,
    }


def backup_archive(source: str | Path, destination: str | Path, key: bytes) -> dict[str, int]:
    """Stage encrypted objects, verify them, then atomically publish the backup."""
    import shutil

    source_path, destination_path = Path(source), Path(destination)
    if source_path.resolve() == destination_path.resolve():
        raise ValueError("backup destination must differ from source")
    if not source_path.is_dir() or source_path.is_symlink():
        raise ValueError("backup source must be an existing, non-symlink directory")
    if destination_path.exists() or destination_path.is_symlink():
        raise FileExistsError("backup destination already exists; refusing overwrite")
    destination_path.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix=".archive-backup-", dir=destination_path.parent))
    shutil.rmtree(staging)
    try:
        shutil.copytree(source_path, staging)
        result = verify_archive(staging, key)
        if result["records_failed"]:
            raise ValueError("backup verification failed")
        if destination_path.exists() or destination_path.is_symlink():
            raise FileExistsError("backup destination appeared during backup; refusing overwrite")
        os.replace(staging, destination_path)
        return result
    except Exception:
        shutil.rmtree(staging, ignore_errors=True)
        raise
