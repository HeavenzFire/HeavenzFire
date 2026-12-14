"""Signed, rollback-capable update staging.

Transport and platform installation are deliberately outside this module. A
caller must verify a release before handing its payload to a desktop, IoT, or
browser-extension installer. No network access or automatic execution occurs.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import shutil
import tempfile
from pathlib import Path
from typing import Any, Mapping

try:
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
except ImportError as exc:  # fail closed; never downgrade to an unsigned mode
    raise RuntimeError("Q17 requires the 'cryptography' package for Ed25519") from exc


class UpdateError(ValueError):
    """Base class for rejected update operations."""


class ManifestError(UpdateError):
    """Malformed or policy-invalid release manifest."""


class SignatureError(UpdateError):
    """Detached signature or trusted-key verification failed."""


_VERSION = re.compile(r"^[0-9]+(?:\.[0-9]+){1,3}(?:[-+][0-9A-Za-z.-]+)?$")
_SHA256 = re.compile(r"^[a-f0-9]{64}$")
_SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$")
_SAFE_CHANNEL = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
_REQUIRED = {"schema", "product", "target", "channel", "version", "sequence",
             "artifact_name", "artifact_size", "artifact_sha256"}


def canonical_manifest(manifest: Mapping[str, Any]) -> bytes:
    """Canonical UTF-8 JSON used as the exact Ed25519 signing payload."""
    return json.dumps(dict(manifest), sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False, allow_nan=False).encode("utf-8")


def _validate_manifest(m: Mapping[str, Any]) -> None:
    if set(m) != _REQUIRED:
        raise ManifestError(f"manifest keys must be exactly: {sorted(_REQUIRED)}")
    if m["schema"] != "heavenzfire.update.v1":
        raise ManifestError("unsupported manifest schema")
    for field in ("product", "target", "channel"):
        if not isinstance(m[field], str) or not m[field].strip() or len(m[field]) > 96:
            raise ManifestError(f"invalid {field}")
    if not _SAFE_CHANNEL.fullmatch(m["channel"]):
        raise ManifestError("channel must be a safe lowercase identifier")
    if m["target"] not in {"desktop", "iot", "extension"}:
        raise ManifestError("target must be desktop, iot, or extension")
    if not isinstance(m["version"], str) or not _VERSION.fullmatch(m["version"]):
        raise ManifestError("invalid version")
    if type(m["sequence"]) is not int or m["sequence"] < 1:
        raise ManifestError("sequence must be a positive integer")
    if not isinstance(m["artifact_name"], str) or not _SAFE_NAME.fullmatch(m["artifact_name"]):
        raise ManifestError("unsafe artifact_name")
    if type(m["artifact_size"]) is not int or m["artifact_size"] < 0:
        raise ManifestError("invalid artifact_size")
    if not isinstance(m["artifact_sha256"], str) or not _SHA256.fullmatch(m["artifact_sha256"]):
        raise ManifestError("invalid artifact_sha256")


def create_manifest(*, product: str, target: str, channel: str, version: str,
                    sequence: int, artifact_name: str, payload: bytes) -> dict[str, Any]:
    m = {
        "schema": "heavenzfire.update.v1", "product": product, "target": target,
        "channel": channel, "version": version, "sequence": sequence,
        "artifact_name": artifact_name, "artifact_size": len(payload),
        "artifact_sha256": hashlib.sha256(payload).hexdigest(),
    }
    _validate_manifest(m)
    return m


def sign_manifest(manifest: Mapping[str, Any], private_key: Ed25519PrivateKey) -> str:
    _validate_manifest(manifest)
    return base64.b64encode(private_key.sign(canonical_manifest(manifest))).decode("ascii")


def verify_release(manifest: Mapping[str, Any], signature_b64: str, payload: bytes,
                   trusted_keys: Mapping[str, bytes], *, key_id: str,
                   expected_product: str, expected_target: str,
                   expected_channel: str) -> dict[str, Any]:
    """Verify trust, signature, scope and bytes; return a detached safe copy."""
    _validate_manifest(manifest)
    if manifest["product"] != expected_product or manifest["target"] != expected_target:
        raise ManifestError("release product/target scope mismatch")
    if manifest["channel"] != expected_channel:
        raise ManifestError("release channel mismatch")
    raw_key = trusted_keys.get(key_id)
    if raw_key is None:
        raise SignatureError("signing key is not trusted")
    try:
        signature = base64.b64decode(signature_b64, validate=True)
        Ed25519PublicKey.from_public_bytes(raw_key).verify(signature, canonical_manifest(manifest))
    except (ValueError, InvalidSignature) as exc:
        raise SignatureError("invalid Ed25519 signature") from exc
    if len(payload) != manifest["artifact_size"]:
        raise ManifestError("artifact size mismatch")
    if hashlib.sha256(payload).hexdigest() != manifest["artifact_sha256"]:
        raise ManifestError("artifact digest mismatch")
    return dict(manifest)


class UpdateStore:
    """Atomic active/previous release pointers over opaque, verified artifacts.

    The installer for each platform consumes only a verified staged artifact.
    The caller controls service quiescence and health checks before activate().
    """
    def __init__(self, root: str | Path):
        self.root = Path(root).resolve()
        self.releases = self.root / "releases"
        self.releases.mkdir(parents=True, exist_ok=True)
        self.state = self.root / "state.json"

    def _read_state(self) -> dict[str, Any]:
        if not self.state.exists():
            return {"active": None, "previous": None}
        try:
            data = json.loads(self.state.read_text("utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise UpdateError("update state is unreadable; refusing mutation") from exc
        if not isinstance(data, dict) or set(data) != {"active", "previous"}:
            raise UpdateError("update state schema invalid")
        return data

    def _write_state(self, data: dict[str, Any]) -> None:
        fd, name = tempfile.mkstemp(prefix=".state-", dir=self.root)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(data, f, sort_keys=True, separators=(",", ":"))
                f.flush()
                os.fsync(f.fileno())
            os.replace(name, self.state)
        finally:
            if os.path.exists(name):
                os.unlink(name)

    def stage(self, manifest: Mapping[str, Any], signature_b64: str, payload: bytes,
              trusted_keys: Mapping[str, bytes], *, key_id: str,
              expected_product: str, expected_target: str,
              expected_channel: str) -> str:
        verified = verify_release(manifest, signature_b64, payload, trusted_keys,
                                  key_id=key_id, expected_product=expected_product,
                                  expected_target=expected_target,
                                  expected_channel=expected_channel)
        release_id = f'{verified["target"]}-{verified["channel"]}-{verified["sequence"]}-{verified["artifact_sha256"][:16]}'
        dest = self.releases / release_id
        if dest.exists():
            existing = dest / verified["artifact_name"]
            if not existing.is_file() or hashlib.sha256(existing.read_bytes()).hexdigest() != verified["artifact_sha256"]:
                raise UpdateError("release id collision or corrupt staged artifact")
            return release_id
        tmp = Path(tempfile.mkdtemp(prefix=".stage-", dir=self.releases))
        try:
            (tmp / verified["artifact_name"]).write_bytes(payload)
            (tmp / "manifest.json").write_bytes(canonical_manifest(verified))
            (tmp / "signature.ed25519").write_text(signature_b64, encoding="ascii")
            os.replace(tmp, dest)
        finally:
            if tmp.exists():
                shutil.rmtree(tmp)
        return release_id

    def activate(self, release_id: str) -> None:
        if not re.fullmatch(r"(desktop|iot|extension)-[A-Za-z0-9._+-]+-[1-9][0-9]*-[a-f0-9]{16}", release_id):
            raise UpdateError("invalid release id")
        if not (self.releases / release_id).is_dir():
            raise UpdateError("release is not staged")
        state = self._read_state()
        if state["active"] == release_id:
            return
        self._write_state({"active": release_id, "previous": state["active"]})

    def rollback(self) -> str:
        state = self._read_state()
        previous = state["previous"]
        if not previous or not (self.releases / previous).is_dir():
            raise UpdateError("no valid previous release to roll back to")
        self._write_state({"active": previous, "previous": state["active"]})
        return previous

    def active_release(self) -> str | None:
        return self._read_state()["active"]
