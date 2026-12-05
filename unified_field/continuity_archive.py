"""Local synthetic-fixture archive with AES-GCM encryption and SHA-256 verification.

This first release deliberately rejects non-synthetic records. It is a prototype,
not a certified records-management or disaster-recovery product.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import shutil
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

try:
    from tools.policy_gate import authorize
except ImportError:  # support direct execution from repository root or package tests
    from policy_gate import authorize  # type: ignore


class ArchiveError(ValueError):
    """Raised when an archive operation fails closed."""


def _canonical(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def _atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=".pending-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    except Exception:
        try:
            os.unlink(temporary)
        except FileNotFoundError:
            pass
        raise


def load_key_from_environment(name: str = "HF_ARCHIVE_KEY_B64") -> bytes:
    encoded = os.environ.get(name, "")
    if not encoded:
        raise ArchiveError(f"{name} is required; do not store the key in the repository")
    try:
        key = base64.b64decode(encoded, validate=True)
    except Exception as exc:
        raise ArchiveError(f"{name} must be valid base64") from exc
    if len(key) != 32:
        raise ArchiveError(f"{name} must decode to exactly 32 bytes")
    return key


class ContinuityArchive:
    """Encrypted local archive. Only explicitly marked synthetic fixtures are accepted."""

    SCHEMA_VERSION = "1.0"
    CONSENT_ACTION = "archive"
    CONSENT_DESTINATION = "local://continuity-archive"
    CONSENT_PURPOSE = "synthetic-test-fixture"
    DATA_CLASS = "synthetic-fixture"

    def __init__(self, root: str | Path, key: bytes):
        if not isinstance(key, bytes) or len(key) != 32:
            raise ArchiveError("AES-256-GCM requires a 32-byte key")
        self.root = Path(root).expanduser().resolve()
        self.objects = self.root / "objects"
        self.manifests = self.root / "manifests"
        self.key = key
        self._cipher = AESGCM(key)
        self.objects.mkdir(parents=True, exist_ok=True)
        self.manifests.mkdir(parents=True, exist_ok=True)

    @classmethod
    def synthetic_consent_request(cls) -> dict[str, Any]:
        return {
            "subject": "local-test-user",
            "action": cls.CONSENT_ACTION,
            "data_classes": [cls.DATA_CLASS],
            "destination": cls.CONSENT_DESTINATION,
            "purpose": cls.CONSENT_PURPOSE,
        }

    @classmethod
    def synthetic_consent_policy(cls) -> dict[str, Any]:
        request = cls.synthetic_consent_request()
        return {
            "schema_version": "1.0",
            "grants": [{
                "id": "synthetic-fixture-grant",
                **request,
                "status": "active",
            }],
        }

    def add_record(
        self,
        content: bytes,
        *,
        consent_policy: dict[str, Any],
        consent_request: dict[str, Any],
        synthetic_fixture: bool = False,
        media_type: str = "application/octet-stream",
    ) -> dict[str, Any]:
        if synthetic_fixture is not True:
            raise ArchiveError("v0.1 accepts synthetic fixtures only")
        if not isinstance(content, bytes) or not content:
            raise ArchiveError("content must be non-empty bytes")
        if media_type != "application/octet-stream" and not (
            isinstance(media_type, str) and "/" in media_type and len(media_type) <= 127
        ):
            raise ArchiveError("invalid media_type")
        expected = self.synthetic_consent_request()
        if consent_request != expected:
            raise ArchiveError("consent request must match the exact synthetic-fixture scope")
        decision = authorize(consent_policy, consent_request)
        if not decision.get("allowed"):
            raise ArchiveError(f"consent denied: {decision.get('reason', 'unknown')}")

        record_id = str(uuid.uuid4())
        nonce = os.urandom(12)
        created_at = datetime.now(timezone.utc).isoformat()
        digest = hashlib.sha256(content).hexdigest()
        aad_fields = {
            "record_id": record_id,
            "schema_version": self.SCHEMA_VERSION,
            "content_digest": digest,
            "media_type": media_type,
            "created_at": created_at,
            "consent_ref": decision["grant_id"],
            "classification": "synthetic",
        }
        ciphertext = self._cipher.encrypt(nonce, content, _canonical(aad_fields))
        _atomic_write(self.objects / f"{record_id}.bin", ciphertext)
        manifest = {
            **aad_fields,
            "object": f"objects/{record_id}.bin",
            "nonce": base64.b64encode(nonce).decode("ascii"),
            "cipher": "AES-256-GCM",
        }
        _atomic_write(self.manifests / f"{record_id}.json", _canonical(manifest) + b"\n")
        return {k: manifest[k] for k in ("record_id", "content_digest", "created_at", "classification")}

    def verify(self) -> dict[str, Any]:
        checked = 0
        errors: list[dict[str, str]] = []
        for manifest_path in sorted(self.manifests.glob("*.json")):
            try:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                record_id = str(uuid.UUID(manifest["record_id"]))
                if manifest_path.name != f"{record_id}.json":
                    raise ArchiveError("manifest filename does not match record_id")
                if manifest.get("schema_version") != self.SCHEMA_VERSION:
                    raise ArchiveError("unsupported schema_version")
                if manifest.get("classification") != "synthetic":
                    raise ArchiveError("non-synthetic record found in v0.1 archive")
                object_path = self.objects / f"{record_id}.bin"
                if manifest.get("object") != f"objects/{record_id}.bin":
                    raise ArchiveError("object reference mismatch")
                nonce = base64.b64decode(manifest["nonce"], validate=True)
                if len(nonce) != 12:
                    raise ArchiveError("invalid AES-GCM nonce")
                aad_fields = {k: manifest[k] for k in (
                    "record_id", "schema_version", "content_digest", "media_type",
                    "created_at", "consent_ref", "classification"
                )}
                plaintext = self._cipher.decrypt(nonce, object_path.read_bytes(), _canonical(aad_fields))
                actual = hashlib.sha256(plaintext).hexdigest()
                if actual != manifest["content_digest"]:
                    raise ArchiveError("plaintext SHA-256 mismatch")
                checked += 1
            except Exception as exc:
                errors.append({"manifest": manifest_path.name, "error": str(exc)})
        extra_objects = {
            p.stem for p in self.objects.glob("*.bin")
        } - {p.stem for p in self.manifests.glob("*.json")}
        for record_id in sorted(extra_objects):
            errors.append({"manifest": f"{record_id}.json", "error": "orphan encrypted object"})
        return {"ok": not errors, "checked": checked, "errors": errors}

    def backup(self, destination: str | Path) -> Path:
        report = self.verify()
        if not report["ok"]:
            raise ArchiveError("backup refused: source archive failed verification")
        target = Path(destination).expanduser().resolve()
        if target == self.root or self.root in target.parents or target in self.root.parents:
            raise ArchiveError("backup destination must be separate from the archive directory")
        if target.exists():
            raise ArchiveError("backup destination already exists; refusing to overwrite")
        shutil.copytree(self.root, target)
        return target

    @classmethod
    def restore(cls, backup: str | Path, destination: str | Path, key: bytes) -> tuple["ContinuityArchive", dict[str, Any]]:
        source = Path(backup).expanduser().resolve()
        target = Path(destination).expanduser().resolve()
        if not source.is_dir():
            raise ArchiveError("backup directory does not exist")
        if target.exists():
            raise ArchiveError("restore destination already exists; refusing to overwrite")
        if target == source or source in target.parents or target in source.parents:
            raise ArchiveError("restore destination must be separate from backup")
        shutil.copytree(source, target)
        restored = cls(target, key)
        report = restored.verify()
        if not report["ok"]:
            shutil.rmtree(target, ignore_errors=True)
            raise ArchiveError("restored archive failed verification")
        return restored, report
