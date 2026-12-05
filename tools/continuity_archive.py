#!/usr/bin/env python3
"""Local encrypted continuity archive. No network access; single-writer prototype."""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import re
import sys
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from policy_gate import authorize

SCHEMA = "heavenzfire.continuity-archive.v1"
MAGIC = b"HFA1"
MAX_RECORD_BYTES = 25 * 1024 * 1024
REQUIRED_ACTION = "archive"
REQUIRED_DESTINATION = "local-continuity-archive"
RECORD_ID = re.compile(r"^[0-9a-f]{32}$")


class ArchiveError(Exception):
    pass


def load_key() -> bytes:
    encoded = os.environ.get("HF_ARCHIVE_KEY_B64", "")
    if not encoded:
        raise ArchiveError("HF_ARCHIVE_KEY_B64 is required; no key is generated or persisted automatically")
    try:
        key = base64.b64decode(encoded, validate=True)
    except ValueError as exc:
        raise ArchiveError("HF_ARCHIVE_KEY_B64 must be valid base64") from exc
    if len(key) != 32:
        raise ArchiveError("archive key must decode to exactly 32 bytes (AES-256-GCM)")
    return key


def _safe_root(root: Path) -> Path:
    root = root.expanduser().resolve()
    root.mkdir(parents=True, exist_ok=True)
    if not root.is_dir():
        raise ArchiveError("archive root is not a directory")
    return root


def _read_manifest(root: Path) -> dict[str, Any]:
    path = root / "manifest.json"
    if not path.exists():
        return {"schema": SCHEMA, "records": []}
    try:
        manifest = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ArchiveError("manifest is unreadable or invalid; refusing to modify archive") from exc
    if (not isinstance(manifest, dict) or manifest.get("schema") != SCHEMA
            or not isinstance(manifest.get("records"), list)):
        raise ArchiveError("unsupported or malformed archive manifest")
    return manifest


def _atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=".hf-tmp-", dir=str(path.parent))
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp_name, path)
    except Exception:
        try:
            os.unlink(temp_name)
        except OSError:
            pass
        raise


def add_record(root: Path, source: Path, policy: Any, request: Any,
               data_class: str, media_type: str, key: bytes) -> dict[str, str]:
    if (not isinstance(request, dict) or request.get("action") != REQUIRED_ACTION
            or request.get("destination") != REQUIRED_DESTINATION):
        raise ArchiveError("archive requires explicit consent for action=archive and destination=local-continuity-archive")
    decision = authorize(policy, request)
    if not decision.get("allowed"):
        raise ArchiveError("consent denied: " + str(decision.get("reason", "unknown")))
    if data_class not in request.get("data_classes", []):
        raise ArchiveError("data_class must be included in the consent request")
    if not isinstance(media_type, str) or not media_type.strip() or len(media_type) > 128:
        raise ArchiveError("media_type must be a non-empty string of at most 128 characters")
    try:
        source_size = source.stat().st_size
    except OSError as exc:
        raise ArchiveError("source file is missing or unreadable") from exc
    if source_size < 1 or source_size > MAX_RECORD_BYTES:
        raise ArchiveError(f"record must contain 1 to {MAX_RECORD_BYTES} bytes")
    data = source.read_bytes()
    if not data or len(data) > MAX_RECORD_BYTES:
        raise ArchiveError(f"record must contain 1 to {MAX_RECORD_BYTES} bytes")
    root = _safe_root(root)
    manifest = _read_manifest(root)
    record_id = uuid.uuid4().hex
    nonce = os.urandom(12)
    ciphertext = MAGIC + nonce + AESGCM(key).encrypt(nonce, data, record_id.encode("ascii"))
    object_name = record_id + ".hfa"
    object_path = root / "objects" / object_name
    _atomic_write(object_path, ciphertext)
    record = {
        "record_id": record_id,
        "object": "objects/" + object_name,
        "data_class": data_class,
        "media_type": media_type,
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
        "consent_grant_id": decision["grant_id"],
        "plaintext_sha256": hashlib.sha256(data).hexdigest(),
        "ciphertext_sha256": hashlib.sha256(ciphertext).hexdigest(),
        "size_bytes": len(data),
    }
    manifest["records"].append(record)
    try:
        _atomic_write(root / "manifest.json",
                      (json.dumps(manifest, indent=2, sort_keys=True) + "\n").encode("utf-8"))
    except Exception:
        object_path.unlink(missing_ok=True)
        raise
    return {"record_id": record_id, "consent_grant_id": decision["grant_id"]}


def _record(manifest: dict[str, Any], record_id: str) -> dict[str, Any]:
    if not RECORD_ID.fullmatch(record_id):
        raise ArchiveError("invalid record id")
    matches = [r for r in manifest["records"]
               if isinstance(r, dict) and r.get("record_id") == record_id]
    if len(matches) != 1:
        raise ArchiveError("record not found or manifest contains duplicate record ids")
    record = matches[0]
    expected = "objects/" + record_id + ".hfa"
    if record.get("object") != expected:
        raise ArchiveError("manifest object path is invalid")
    return record


def _decrypt(root: Path, record: dict[str, Any], key: bytes) -> bytes:
    record_id = record["record_id"]
    path = root / "objects" / (record_id + ".hfa")
    try:
        blob = path.read_bytes()
    except OSError as exc:
        raise ArchiveError("encrypted object is missing or unreadable") from exc
    if hashlib.sha256(blob).hexdigest() != record.get("ciphertext_sha256"):
        raise ArchiveError("ciphertext digest mismatch")
    if len(blob) < 4 + 12 + 16 or blob[:4] != MAGIC:
        raise ArchiveError("invalid encrypted object format")
    try:
        plaintext = AESGCM(key).decrypt(blob[4:16], blob[16:], record_id.encode("ascii"))
    except Exception as exc:
        raise ArchiveError("authenticated decryption failed") from exc
    if hashlib.sha256(plaintext).hexdigest() != record.get("plaintext_sha256"):
        raise ArchiveError("plaintext digest mismatch")
    if len(plaintext) != record.get("size_bytes"):
        raise ArchiveError("plaintext size mismatch")
    return plaintext


def verify_archive(root: Path, key: bytes) -> dict[str, int]:
    root = _safe_root(root)
    manifest = _read_manifest(root)
    seen: set[str] = set()
    for entry in manifest["records"]:
        if not isinstance(entry, dict):
            raise ArchiveError("manifest contains a non-object record")
        record_id = entry.get("record_id")
        if not isinstance(record_id, str) or record_id in seen:
            raise ArchiveError("manifest contains invalid or duplicate record ids")
        seen.add(record_id)
        record = _record(manifest, record_id)
        _decrypt(root, record, key)
    return {"records_verified": len(seen)}


def restore_record(root: Path, record_id: str, destination: Path, key: bytes) -> dict[str, str]:
    root = _safe_root(root)
    manifest = _read_manifest(root)
    record = _record(manifest, record_id)
    plaintext = _decrypt(root, record, key)
    destination = destination.expanduser().resolve()
    if destination.exists():
        raise ArchiveError("restore destination already exists; refusing to overwrite")
    _atomic_write(destination, plaintext)
    return {"record_id": record_id, "restored_path": str(destination)}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", required=True, type=Path)
    sub = parser.add_subparsers(dest="command", required=True)
    add = sub.add_parser("add")
    add.add_argument("--input", required=True, type=Path)
    add.add_argument("--policy", required=True, type=Path)
    add.add_argument("--request", required=True, type=Path)
    add.add_argument("--data-class", required=True)
    add.add_argument("--media-type", required=True)
    restore = sub.add_parser("restore")
    restore.add_argument("--record-id", required=True)
    restore.add_argument("--output", required=True, type=Path)
    sub.add_parser("verify")
    args = parser.parse_args(argv)
    try:
        key = load_key()
        if args.command == "add":
            policy = json.loads(args.policy.read_text(encoding="utf-8"))
            request = json.loads(args.request.read_text(encoding="utf-8"))
            result = add_record(args.archive, args.input, policy, request,
                                args.data_class, args.media_type, key)
        elif args.command == "restore":
            result = restore_record(args.archive, args.record_id, args.output, key)
        else:
            result = verify_archive(args.archive, key)
        print(json.dumps(result, sort_keys=True))
        return 0
    except (ArchiveError, OSError, json.JSONDecodeError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
