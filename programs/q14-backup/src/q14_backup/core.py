"""Authenticated, local-only backup format for desktop and edge-hub directories.

Format: magic || 16-byte scrypt salt || 12-byte AES-GCM nonce || ciphertext.
The encrypted plaintext is a tar stream containing a canonical manifest and
regular files. No network access, telemetry, shell execution, or key storage.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import secrets
import shutil
import stat
import tarfile
import tempfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import Iterable

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

MAGIC = b"HFQ14BKP1"
SALT_BYTES = 16
NONCE_BYTES = 12
KEY_BYTES = 32
SCRYPT_N = 2**14
SCRYPT_R = 8
SCRYPT_P = 1
MAX_BACKUP_BYTES = 2 * 1024 * 1024 * 1024
MAX_FILES = 100_000
MAX_MANIFEST_BYTES = 16 * 1024 * 1024


class BackupError(Exception):
    """Base error for expected backup failures."""


class BackupFormatError(BackupError):
    """The backup container is malformed or unsupported."""


class IntegrityError(BackupError):
    """Authentication or content-integrity verification failed."""


def _password_bytes(password: str | bytes) -> bytes:
    value = password.encode("utf-8") if isinstance(password, str) else password
    if not isinstance(value, bytes) or len(value) < 12:
        raise ValueError("password must contain at least 12 UTF-8 bytes")
    return value


def _derive_key(password: str | bytes, salt: bytes) -> bytes:
    return Scrypt(salt=salt, length=KEY_BYTES, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P).derive(
        _password_bytes(password)
    )


def _safe_relative(raw: str) -> PurePosixPath:
    if not isinstance(raw, str) or not raw or "\x00" in raw or "\\" in raw:
        raise BackupFormatError("invalid archive path")
    path = PurePosixPath(raw)
    if path.is_absolute() or any(part in ("", ".", "..") for part in path.parts):
        raise BackupFormatError("unsafe archive path")
    if path.parts and ":" in path.parts[0]:
        raise BackupFormatError("drive-qualified archive path rejected")
    return path


def _collect(source: Path) -> list[tuple[str, bytes]]:
    if not source.is_dir():
        raise BackupError(f"source directory does not exist: {source}")
    found: list[tuple[str, bytes]] = []
    for path in sorted(source.rglob("*")):
        info = path.lstat()
        if stat.S_ISLNK(info.st_mode):
            raise BackupError(f"symbolic links are not supported: {path.relative_to(source)}")
        if stat.S_ISDIR(info.st_mode):
            continue
        if not stat.S_ISREG(info.st_mode):
            raise BackupError(f"non-regular file is not supported: {path.relative_to(source)}")
        relative = path.relative_to(source).as_posix()
        _safe_relative(relative)
        found.append((relative, path.read_bytes()))
        if len(found) > MAX_FILES:
            raise BackupError("file-count limit exceeded")
    return found


def _tar_payload(files: Iterable[tuple[str, bytes]], source_label: str) -> bytes:
    entries = list(files)
    manifest = {
        "format": "heavenzfire-q14",
        "version": 1,
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "source_label": source_label[:128],
        "files": [
            {"path": name, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
            for name, data in entries
        ],
    }
    manifest_bytes = json.dumps(
        manifest, sort_keys=True, separators=(",", ":"), ensure_ascii=False
    ).encode("utf-8")
    if len(manifest_bytes) > MAX_MANIFEST_BYTES:
        raise BackupError("manifest size limit exceeded")
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode="w", format=tarfile.PAX_FORMAT) as archive:
        info = tarfile.TarInfo("manifest.json")
        info.size = len(manifest_bytes)
        info.mode = 0o600
        info.mtime = 0
        archive.addfile(info, io.BytesIO(manifest_bytes))
        for name, data in entries:
            info = tarfile.TarInfo(name)
            info.size = len(data)
            info.mode = 0o600
            info.mtime = 0
            archive.addfile(info, io.BytesIO(data))
    return output.getvalue()


def create_backup(source: str | Path, destination: str | Path, password: str | bytes,
                  *, source_label: str = "local-device") -> dict:
    """Create an encrypted backup atomically; destination must not be inside source."""
    source_path = Path(source).resolve()
    destination_path = Path(destination).absolute()
    if destination_path.resolve().is_relative_to(source_path):
        raise BackupError("backup destination must be outside the source directory")
    destination_path.parent.mkdir(parents=True, exist_ok=True)
    files = _collect(source_path)
    payload = _tar_payload(files, source_label)
    salt, nonce = secrets.token_bytes(SALT_BYTES), secrets.token_bytes(NONCE_BYTES)
    aad = MAGIC + salt + nonce
    ciphertext = AESGCM(_derive_key(password, salt)).encrypt(nonce, payload, aad)
    blob = aad + ciphertext
    if len(blob) > MAX_BACKUP_BYTES:
        raise BackupError("backup size limit exceeded")
    fd, temp_name = tempfile.mkstemp(prefix=".q14-", suffix=".tmp", dir=destination_path.parent)
    try:
        if hasattr(os, "fchmod"):
            os.fchmod(fd, 0o600)
        with os.fdopen(fd, "wb") as handle:
            handle.write(blob)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_name, destination_path)
    except Exception:
        try:
            os.unlink(temp_name)
        except FileNotFoundError:
            pass
        raise
    return {
        "backup": str(destination_path),
        "file_count": len(files),
        "plaintext_bytes": sum(len(data) for _, data in files),
        "encrypted_bytes": len(blob),
        "sha256": hashlib.sha256(blob).hexdigest(),
        "format_version": 1,
    }


def _read_payload(backup: str | Path, password: str | bytes) -> bytes:
    path = Path(backup)
    size = path.stat().st_size
    minimum = len(MAGIC) + SALT_BYTES + NONCE_BYTES + 16
    if size < minimum or size > MAX_BACKUP_BYTES:
        raise BackupFormatError("backup size is invalid")
    blob = path.read_bytes()
    if not blob.startswith(MAGIC):
        raise BackupFormatError("unknown backup format")
    offset = len(MAGIC)
    salt = blob[offset:offset + SALT_BYTES]
    nonce = blob[offset + SALT_BYTES:offset + SALT_BYTES + NONCE_BYTES]
    aad = MAGIC + salt + nonce
    try:
        return AESGCM(_derive_key(password, salt)).decrypt(
            nonce, blob[offset + SALT_BYTES + NONCE_BYTES:], aad
        )
    except (InvalidTag, ValueError) as exc:
        raise IntegrityError("authentication failed: wrong key or modified backup") from exc


def _verified_entries(payload: bytes) -> tuple[dict, list[tuple[str, bytes]]]:
    try:
        with tarfile.open(fileobj=io.BytesIO(payload), mode="r:") as archive:
            members = archive.getmembers()
            if not members or len(members) > MAX_FILES + 1:
                raise BackupFormatError("archive member count is invalid")
            if members[0].name != "manifest.json" or not members[0].isfile():
                raise BackupFormatError("manifest must be the first regular file")
            manifest_file = archive.extractfile(members[0])
            if manifest_file is None:
                raise BackupFormatError("manifest cannot be read")
            manifest_bytes = manifest_file.read(MAX_MANIFEST_BYTES + 1)
            if len(manifest_bytes) > MAX_MANIFEST_BYTES:
                raise BackupFormatError("manifest size limit exceeded")
            manifest = json.loads(manifest_bytes)
            if manifest.get("format") != "heavenzfire-q14" or manifest.get("version") != 1:
                raise BackupFormatError("unsupported manifest version")
            declared = manifest.get("files")
            if not isinstance(declared, list) or len(declared) != len(members) - 1:
                raise BackupFormatError("manifest/member count mismatch")
            entries = []
            seen = set()
            for member, item in zip(members[1:], declared):
                rel = _safe_relative(item.get("path"))
                name = rel.as_posix()
                if name in seen or member.name != name or not member.isfile():
                    raise BackupFormatError("duplicate, mismatched, or non-regular archive member")
                seen.add(name)
                if member.size < 0 or member.size > MAX_BACKUP_BYTES:
                    raise BackupFormatError("member size is invalid")
                stream = archive.extractfile(member)
                if stream is None:
                    raise BackupFormatError("archive member cannot be read")
                data = stream.read(MAX_BACKUP_BYTES + 1)
                if len(data) != member.size or len(data) != item.get("size"):
                    raise IntegrityError(f"size mismatch: {name}")
                if hashlib.sha256(data).hexdigest() != item.get("sha256"):
                    raise IntegrityError(f"digest mismatch: {name}")
                entries.append((name, data))
            return manifest, entries
    except (tarfile.TarError, json.JSONDecodeError, KeyError, TypeError, AttributeError) as exc:
        if isinstance(exc, BackupError):
            raise
        raise BackupFormatError("malformed encrypted payload") from exc


def inspect_backup(backup: str | Path, password: str | bytes) -> dict:
    """Authenticate and validate every manifest entry without writing files."""
    payload = _read_payload(backup, password)
    manifest, entries = _verified_entries(payload)
    return {
        "valid": True,
        "format_version": manifest["version"],
        "created_utc": manifest["created_utc"],
        "source_label": manifest["source_label"],
        "file_count": len(entries),
        "plaintext_bytes": sum(len(data) for _, data in entries),
        "ciphertext_sha256": hashlib.sha256(Path(backup).read_bytes()).hexdigest(),
    }


def verify_backup(backup: str | Path, password: str | bytes) -> bool:
    inspect_backup(backup, password)
    return True


def restore_backup(backup: str | Path, destination: str | Path, password: str | bytes) -> dict:
    """Restore into a new destination via sibling staging; never overwrite existing data."""
    target = Path(destination).absolute()
    if target.exists():
        raise BackupError("restore destination already exists; refusing overwrite")
    target.parent.mkdir(parents=True, exist_ok=True)
    payload = _read_payload(backup, password)
    manifest, entries = _verified_entries(payload)
    staging = Path(tempfile.mkdtemp(prefix=".q14-restore-", dir=target.parent))
    try:
        for name, data in entries:
            rel = _safe_relative(name)
            output = staging.joinpath(*rel.parts)
            output.parent.mkdir(parents=True, exist_ok=True)
            with output.open("xb") as handle:
                handle.write(data)
            if hasattr(os, "chmod"):
                os.chmod(output, 0o600)
        # Atomic publication: destination must remain absent.
        os.rename(staging, target)
    except Exception:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    return {
        "restored_to": str(target),
        "file_count": len(entries),
        "plaintext_bytes": sum(len(data) for _, data in entries),
        "manifest_created_utc": manifest["created_utc"],
        "verified": True,
    }
