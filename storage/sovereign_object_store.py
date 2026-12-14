"""Local-first encrypted content-addressed object storage prototype.

The caller owns key custody. A 32-byte vault key is supplied at construction and
is never written by this module. Use only synthetic data until a separate
security review approves key lifecycle, access control, and deployment policy.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import tempfile
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

_OBJECT_MAGIC = b"HFOS1"
_BACKUP_MAGIC = b"HFBK1"
_OBJECT_AAD_PREFIX = b"HFOS1:"
_BACKUP_AAD = b"HeavenzFire sovereign storage backup v1"
_OBJECT_ID_RE = re.compile(r"^[0-9a-f]{64}$")


class StorageError(Exception):
    """Base exception for storage failures."""


class IntegrityError(StorageError):
    """Raised when ciphertext, authentication, or content addressing fails."""


class BackupFormatError(StorageError):
    """Raised when a backup is malformed or unsupported."""


def _atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=".hf-write-", dir=str(path.parent))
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


class SovereignObjectStore:
    """AES-256-GCM encrypted object store with vault-scoped HMAC addresses.

    Object IDs are HMAC-SHA256(key, plaintext), which avoids exposing raw
    plaintext hashes to a storage observer. IDs still reveal equality within
    one vault. Cross-vault deduplication is intentionally not supported.
    """

    def __init__(self, root: str | Path, key: bytes):
        if not isinstance(key, bytes) or len(key) != 32:
            raise ValueError("key must be exactly 32 bytes")
        self.root = Path(root)
        self.objects = self.root / "objects"
        self.objects.mkdir(parents=True, exist_ok=True)
        self._key = key
        self._aead = AESGCM(key)

    def _object_id(self, plaintext: bytes) -> str:
        return hmac.new(self._key, plaintext, hashlib.sha256).hexdigest()

    def _path_for(self, object_id: str) -> Path:
        if not isinstance(object_id, str) or not _OBJECT_ID_RE.fullmatch(object_id):
            raise ValueError("invalid object id")
        return self.objects / object_id[:2] / object_id[2:]

    def _encode(self, object_id: str, plaintext: bytes) -> bytes:
        nonce = os.urandom(12)
        aad = _OBJECT_AAD_PREFIX + object_id.encode("ascii")
        return _OBJECT_MAGIC + nonce + self._aead.encrypt(nonce, plaintext, aad)

    def _decode(self, object_id: str, blob: bytes) -> bytes:
        if len(blob) < len(_OBJECT_MAGIC) + 12 + 16 or not blob.startswith(_OBJECT_MAGIC):
            raise IntegrityError("invalid or truncated object")
        nonce = blob[len(_OBJECT_MAGIC):len(_OBJECT_MAGIC) + 12]
        ciphertext = blob[len(_OBJECT_MAGIC) + 12:]
        aad = _OBJECT_AAD_PREFIX + object_id.encode("ascii")
        try:
            plaintext = self._aead.decrypt(nonce, ciphertext, aad)
        except InvalidTag as exc:
            raise IntegrityError("object authentication failed") from exc
        if not hmac.compare_digest(self._object_id(plaintext), object_id):
            raise IntegrityError("object address does not match plaintext")
        return plaintext

    def put(self, plaintext: bytes) -> str:
        if not isinstance(plaintext, bytes):
            raise TypeError("plaintext must be bytes")
        object_id = self._object_id(plaintext)
        path = self._path_for(object_id)
        if path.exists():
            if self._decode(object_id, path.read_bytes()) != plaintext:
                raise IntegrityError("existing object failed verification")
            return object_id
        _atomic_write(path, self._encode(object_id, plaintext))
        return object_id

    def get(self, object_id: str) -> bytes:
        path = self._path_for(object_id)
        try:
            blob = path.read_bytes()
        except FileNotFoundError as exc:
            raise KeyError(object_id) from exc
        return self._decode(object_id, blob)

    def contains(self, object_id: str) -> bool:
        return self._path_for(object_id).is_file()

    def delete(self, object_id: str) -> bool:
        path = self._path_for(object_id)
        try:
            path.unlink()
        except FileNotFoundError:
            return False
        try:
            path.parent.rmdir()
        except OSError:
            pass
        return True

    def list_ids(self) -> list[str]:
        found: list[str] = []
        if not self.objects.exists():
            return found
        for shard in self.objects.iterdir():
            if not shard.is_dir() or not re.fullmatch(r"[0-9a-f]{2}", shard.name):
                continue
            for item in shard.iterdir():
                object_id = shard.name + item.name
                if item.is_file() and _OBJECT_ID_RE.fullmatch(object_id):
                    found.append(object_id)
        return sorted(found)

    def backup(self, destination: str | Path) -> Path:
        """Create a single authenticated, encrypted backup file."""
        objects: dict[str, str] = {}
        for object_id in self.list_ids():
            blob = self._path_for(object_id).read_bytes()
            self._decode(object_id, blob)
            objects[object_id] = base64.b64encode(blob).decode("ascii")
        payload = json.dumps(
            {"format": "heavenzfire.object-store.backup.v1", "objects": objects},
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
        nonce = os.urandom(12)
        encrypted = _BACKUP_MAGIC + nonce + self._aead.encrypt(nonce, payload, _BACKUP_AAD)
        destination = Path(destination)
        _atomic_write(destination, encrypted)
        return destination

    @classmethod
    def restore_backup(
        cls, source: str | Path, destination: str | Path, key: bytes
    ) -> "SovereignObjectStore":
        """Validate the complete backup, then restore into an empty destination."""
        if not isinstance(key, bytes) or len(key) != 32:
            raise ValueError("key must be exactly 32 bytes")
        destination = Path(destination)
        if destination.exists() and (
            not destination.is_dir() or any(destination.iterdir())
        ):
            raise StorageError("restore destination must be an empty directory")
        raw = Path(source).read_bytes()
        if len(raw) < len(_BACKUP_MAGIC) + 12 + 16 or not raw.startswith(_BACKUP_MAGIC):
            raise BackupFormatError("invalid or truncated backup")
        nonce = raw[len(_BACKUP_MAGIC):len(_BACKUP_MAGIC) + 12]
        try:
            payload = AESGCM(key).decrypt(
                nonce, raw[len(_BACKUP_MAGIC) + 12:], _BACKUP_AAD
            )
        except InvalidTag as exc:
            raise IntegrityError("backup authentication failed") from exc
        try:
            decoded = json.loads(payload.decode("utf-8"))
            if decoded.get("format") != "heavenzfire.object-store.backup.v1":
                raise BackupFormatError("unsupported backup format")
            objects = decoded["objects"]
            if not isinstance(objects, dict):
                raise BackupFormatError("backup objects must be an object")
        except (UnicodeDecodeError, json.JSONDecodeError, KeyError, AttributeError) as exc:
            raise BackupFormatError("malformed backup payload") from exc

        # Validate every object before creating or writing into the destination.
        validated: list[tuple[str, bytes]] = []
        verifier = cls.__new__(cls)
        verifier._key = key
        verifier._aead = AESGCM(key)
        for object_id, encoded_blob in objects.items():
            if not isinstance(object_id, str) or not _OBJECT_ID_RE.fullmatch(object_id):
                raise BackupFormatError("invalid object id in backup")
            try:
                blob = base64.b64decode(encoded_blob, validate=True)
            except (ValueError, TypeError) as exc:
                raise BackupFormatError("invalid object encoding") from exc
            verifier._decode(object_id, blob)
            validated.append((object_id, blob))

        store = cls(destination, key)
        for object_id, blob in validated:
            _atomic_write(store._path_for(object_id), blob)
        if store.list_ids() != sorted(objects):
            raise IntegrityError("restored object inventory mismatch")
        return store
