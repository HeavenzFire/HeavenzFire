"""Ed25519 verifier for public snapshots exported by the Node trust registry.

The snapshot is public-key-only. Refresh/reconstruct this verifier whenever the
authoritative registry snapshot changes; stale snapshots must not be used for
authorization. This module never generates or stores private keys.
"""
from __future__ import annotations

import hashlib
import re
import time
from pathlib import Path
from typing import Callable, Iterable
import json


_KEY_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$")
_PRINCIPAL_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
_MAX_SAFE_INTEGER = (1 << 53) - 1


class Ed25519PrincipalVerifier:
    """Verify one principal-bound signature against a Node-exported trust snapshot.

    trusted_keys must be the public-only array returned by
    Ed25519TrustRegistry.exportPublicRegistry(). Registry times are Unix
    milliseconds. Rebuild the verifier after a registry update.
    """

    def __init__(
        self,
        trusted_keys: Iterable[dict],
        now_ms: Callable[[], int] | None = None,
    ) -> None:
        try:
            from cryptography.hazmat.primitives import serialization
            from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
        except ImportError as exc:
            raise RuntimeError("cryptography_ed25519_dependency_required") from exc

        if now_ms is not None and not callable(now_ms):
            raise TypeError("clock_invalid")
        self._now_ms = now_ms or (lambda: int(time.time() * 1000))
        self._keys: dict[tuple[str, str], tuple[object, int, int, bool]] = {}
        fingerprints: set[bytes] = set()
        entries = list(trusted_keys)
        if not entries:
            raise ValueError("explicit_trust_anchor_required")

        for item in entries:
            if not isinstance(item, dict):
                raise TypeError("trust_entry_malformed")
            principal_id = item.get("principalId")
            key_id = item.get("keyId")
            public_key_pem = item.get("publicKey")
            valid_from = item.get("validFrom")
            valid_until = item.get("validUntil")
            revoked = item.get("revoked")
            if (not isinstance(principal_id, str) or not _PRINCIPAL_ID.fullmatch(principal_id)
                    or not isinstance(key_id, str) or not _KEY_ID.fullmatch(key_id)
                    or not isinstance(public_key_pem, str) or len(public_key_pem) > 4096
                    or type(valid_from) is not int or type(valid_until) is not int
                    or valid_from < 0 or valid_until <= valid_from
                    or valid_until > _MAX_SAFE_INTEGER or type(revoked) is not bool):
                raise ValueError("trust_entry_malformed")
            ref = (principal_id, key_id)
            if ref in self._keys:
                raise ValueError("trust_entry_duplicate")
            public_key = serialization.load_pem_public_key(public_key_pem.encode("ascii"))
            if not isinstance(public_key, Ed25519PublicKey):
                raise ValueError("public_key_not_ed25519")
            fingerprint = hashlib.sha256(
                public_key.public_bytes(
                    serialization.Encoding.DER,
                    serialization.PublicFormat.SubjectPublicKeyInfo,
                )
            ).digest()
            if fingerprint in fingerprints:
                raise ValueError("public_key_already_bound")
            fingerprints.add(fingerprint)
            self._keys[ref] = (public_key, valid_from, valid_until, revoked)

    @classmethod
    def from_json_file(
        cls, path: str | Path, now_ms: Callable[[], int] | None = None
    ) -> "Ed25519PrincipalVerifier":
        """Load a public registry snapshot; reload by constructing a new instance."""
        snapshot = json.loads(Path(path).read_text(encoding="utf-8"))
        if not isinstance(snapshot, list):
            raise ValueError("public_registry_snapshot_malformed")
        return cls(snapshot, now_ms=now_ms)

    def verify(
        self, principal_id: str, key_id: str, payload: bytes, signature: bytes
    ) -> bool:
        if (not isinstance(principal_id, str) or not _PRINCIPAL_ID.fullmatch(principal_id)
                or not isinstance(key_id, str) or not _KEY_ID.fullmatch(key_id)
                or not isinstance(payload, bytes) or not isinstance(signature, bytes)
                or len(signature) != 64):
            return False
        entry = self._keys.get((principal_id, key_id))
        if entry is None:
            return False
        public_key, valid_from, valid_until, revoked = entry
        if revoked:
            return False
        try:
            now = self._now_ms()
        except Exception:
            return False
        if type(now) is not int or now < valid_from or now >= valid_until:
            return False
        try:
            public_key.verify(signature, payload)
            return True
        except Exception:
            return False
