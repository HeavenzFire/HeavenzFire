"""Legion local-first IoT policy core. Python standard library only."""
from __future__ import annotations
from dataclasses import dataclass, field
from enum import IntEnum
from hashlib import sha256
import json
import time
from typing import Iterable


class Decision(IntEnum):
    DENY = -1
    ABSTAIN = 0
    ALLOW = 1


@dataclass(frozen=True)
class DeviceIdentity:
    device_id: str
    public_key_fingerprint: str
    owner_id: str
    enabled: bool = True


@dataclass
class Policy:
    owner_id: str
    devices: dict[str, DeviceIdentity] = field(default_factory=dict)
    mqtt_topic_prefixes: dict[str, tuple[str, ...]] = field(default_factory=dict)
    coap_resources: dict[str, tuple[str, ...]] = field(default_factory=dict)
    egress_allowlist: set[str] = field(default_factory=set)
    federation_peers: set[str] = field(default_factory=set)

    def enroll(self, identity: DeviceIdentity) -> None:
        if not identity.device_id or not identity.public_key_fingerprint:
            raise ValueError("device_id and public key fingerprint are required")
        if identity.owner_id != self.owner_id:
            raise PermissionError("only owner-authorized identities may enroll")
        existing = self.devices.get(identity.device_id)
        if existing and existing.public_key_fingerprint != identity.public_key_fingerprint:
            raise PermissionError("identity key rotation requires explicit revocation workflow")
        self.devices[identity.device_id] = identity

    def revoke(self, device_id: str) -> None:
        identity = self.devices.get(device_id)
        if identity:
            self.devices[device_id] = DeviceIdentity(
                identity.device_id, identity.public_key_fingerprint,
                identity.owner_id, enabled=False)

    def _active(self, device_id: str) -> bool:
        item = self.devices.get(device_id)
        return bool(item and item.enabled and item.owner_id == self.owner_id)

    def authorize_message(self, device_id: str, topic: str, operation: str) -> Decision:
        if not self._active(device_id) or operation not in {"publish", "subscribe"}:
            return Decision.DENY
        prefixes = self.mqtt_topic_prefixes.get(device_id, ())
        # Prefix matching is segment-boundary safe; no wildcard expansion here.
        if any(topic == p or topic.startswith(p.rstrip("/") + "/") for p in prefixes):
            return Decision.ALLOW
        return Decision.DENY

    def authorize_resource(self, device_id: str, path: str, method: str) -> Decision:
        if not self._active(device_id) or method not in {"GET", "POST", "PUT", "DELETE"}:
            return Decision.DENY
        paths = self.coap_resources.get(device_id, ())
        return Decision.ALLOW if path in paths else Decision.DENY

    def authorize_egress(self, destination: str) -> Decision:
        return Decision.ALLOW if destination in self.egress_allowlist else Decision.DENY

    def authorize_peer(self, peer_id: str) -> Decision:
        return Decision.ALLOW if peer_id in self.federation_peers else Decision.DENY


def ternary_gate(decisions: Iterable[Decision]) -> Decision:
    """Fail closed: any DENY wins; ALLOW only if all inputs explicitly ALLOW."""
    values = tuple(decisions)
    if not values or Decision.DENY in values:
        return Decision.DENY
    if all(v == Decision.ALLOW for v in values):
        return Decision.ALLOW
    return Decision.ABSTAIN


def artifact_digest(data: bytes) -> str:
    return sha256(data).hexdigest()


def verify_ota_manifest(manifest: dict, signature: bytes, public_key: bytes,
                        artifact: bytes) -> bool:
    """Verify Ed25519-signed canonical manifest and artifact digest.

    Requires 'cryptography'. Signature covers canonical JSON excluding 'signature'.
    """
    try:
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
        payload = {k: v for k, v in manifest.items() if k != "signature"}
        canonical = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
        Ed25519PublicKey.from_public_bytes(public_key).verify(signature, canonical)
        if payload.get("algorithm") != "Ed25519":
            return False
        if payload.get("artifact_sha256") != artifact_digest(artifact):
            return False
        if not payload.get("device_model") or not payload.get("version"):
            return False
        return True
    except (ImportError, ValueError, TypeError, KeyError):
        return False
    except Exception:
        return False


@dataclass
class SeraphimWatcher:
    """Local-only health watcher; caller supplies observations, no network calls."""
    last_seen: dict[str, float] = field(default_factory=dict)
    revoked: set[str] = field(default_factory=set)

    def observe(self, device_id: str, observed_at: float | None = None) -> None:
        if device_id not in self.revoked:
            self.last_seen[device_id] = time.time() if observed_at is None else observed_at

    def revoke(self, device_id: str) -> None:
        self.revoked.add(device_id)
        self.last_seen.pop(device_id, None)

    def stale_devices(self, now: float, max_age_seconds: float) -> set[str]:
        return {device for device, seen in self.last_seen.items()
                if now - seen > max_age_seconds}
