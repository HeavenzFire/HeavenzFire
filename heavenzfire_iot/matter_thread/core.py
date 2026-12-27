"""Sovereign IoT policy core; Python standard library only."""
from __future__ import annotations
from dataclasses import dataclass, field
from enum import Enum
from urllib.parse import urlsplit
import hashlib, hmac, time
from typing import Iterable

def _normalize_origin(origin: str) -> str:
    value = origin.strip().rstrip("/")
    try:
        parsed = urlsplit(value)
        host = (parsed.hostname or "").lower()
        port = parsed.port
    except ValueError as exc:
        raise ValueError("invalid origin") from exc
    secure = parsed.scheme == "https" and bool(host)
    loopback = parsed.scheme == "http" and host in {"localhost", "127.0.0.1", "::1"}
    if (not value or "*" in value or not (secure or loopback) or parsed.username or parsed.password
            or parsed.path not in ("", "/") or parsed.query or parsed.fragment):
        raise ValueError("origin must be an exact HTTPS or loopback origin without path, credentials, query, or fragment")
    if port is not None and not (1 <= port <= 65535):
        raise ValueError("invalid port")
    return value

class HealthState(str, Enum):
    HEALTHY = "healthy"
    DEGRADED = "degraded"
    ISOLATED = "isolated"
    OFFLINE = "offline"

@dataclass(frozen=True)
class DeviceIdentity:
    device_id: str
    owner_id: str
    origin: str
    public_key_fingerprint: str
    protocols: tuple[str, ...] = ("matter", "thread")

    def __post_init__(self):
        for name, value in (("device_id", self.device_id), ("owner_id", self.owner_id), ("origin", self.origin), ("fingerprint", self.public_key_fingerprint)):
            if not value or not value.strip():
                raise ValueError(f"{name} must be non-empty")
        _normalize_origin(self.origin)
        if any(p not in {"matter", "thread", "mqtt", "coap"} for p in self.protocols):
            raise ValueError("unsupported protocol")

class EgressPolicy:
    """Exact allowlist; default-deny, no wildcard or implicit DNS allowance."""
    def __init__(self, allowed_origins: Iterable[str] = ()):
        self._allowed = frozenset(_normalize_origin(x) for x in allowed_origins)

    def allows(self, destination: str) -> bool:
        try:
            return _normalize_origin(destination) in self._allowed
        except ValueError:
            return False

    @property
    def allowed_origins(self):
        return tuple(sorted(self._allowed))

class DeviceRegistry:
    def __init__(self, owner_id: str):
        if not owner_id:
            raise ValueError("owner_id required")
        self.owner_id = owner_id
        self._devices = {}

    def enroll(self, identity: DeviceIdentity):
        if identity.owner_id != self.owner_id:
            raise PermissionError("device owner mismatch")
        prior = self._devices.get(identity.device_id)
        if prior and prior != identity:
            raise PermissionError("identity replacement requires explicit re-key workflow")
        self._devices[identity.device_id] = identity

    def get(self, device_id: str):
        return self._devices[device_id]

    def __contains__(self, device_id: str):
        return device_id in self._devices

@dataclass
class FractalNode:
    node_id: str
    level: str
    parent_id: str | None = None
    children: set[str] = field(default_factory=set)

    def attach(self, child: "FractalNode"):
        if child.node_id == self.node_id:
            raise ValueError("node cannot parent itself")
        if child.parent_id not in (None, self.node_id):
            raise ValueError("child already has another parent")
        child.parent_id = self.node_id
        self.children.add(child.node_id)

@dataclass(frozen=True)
class UpdateManifest:
    device_id: str
    version: str
    payload_sha256: str
    signature_hex: str

def verify_update_signature(manifest: UpdateManifest, payload: bytes, verification_key: bytes) -> bool:
    """HMAC-SHA256 reference verifier; production asymmetric signatures need a vetted key backend."""
    digest = hashlib.sha256(payload).hexdigest()
    if not hmac.compare_digest(digest, manifest.payload_sha256):
        return False
    expected = hmac.new(verification_key, digest.encode("ascii"), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, manifest.signature_hex)

class EventJournal:
    """Append-only in-process journal. Persistence/encryption is deployment supplied."""
    def __init__(self, max_events: int = 10000):
        if max_events < 1:
            raise ValueError("max_events must be positive")
        self.max_events = max_events
        self._events = []

    def append(self, event_type: str, subject: str, detail: str):
        self._events.append({"sequence": len(self._events)+1, "ts_monotonic": time.monotonic(), "type": event_type, "subject": subject, "detail": detail})
        if len(self._events) > self.max_events:
            self._events.pop(0)

    def snapshot(self):
        return tuple(dict(x) for x in self._events)

class SeraphimWatcher:
    """Local observer; records policy events and never performs network discovery."""
    def __init__(self, journal: EventJournal):
        self.journal = journal
        self._health = {}

    def observe_egress(self, device_id: str, destination: str, policy: EgressPolicy):
        allowed = policy.allows(destination)
        if not allowed:
            self._health[device_id] = HealthState.ISOLATED
            self.journal.append("egress_denied", device_id, destination)
        return allowed

    def set_health(self, device_id: str, state: HealthState):
        self._health[device_id] = state
        self.journal.append("health_changed", device_id, state.value)

    def health(self, device_id: str):
        return self._health.get(device_id, HealthState.OFFLINE)

class SovereignRuntime:
    """Bounded local control plane; concrete adapters enforce transport security."""
    def __init__(self, owner_id: str, policy: EgressPolicy | None = None):
        self.registry = DeviceRegistry(owner_id)
        self.policy = policy or EgressPolicy()
        self.journal = EventJournal()
        self.watcher = SeraphimWatcher(self.journal)
        self.online = False

    def commission(self, identity: DeviceIdentity):
        self.registry.enroll(identity)
        self.journal.append("device_enrolled", identity.device_id, ",".join(identity.protocols))

    def authorize_transport(self, device_id: str, destination: str):
        if device_id not in self.registry:
            self.journal.append("unknown_device", device_id, "transport denied")
            return False
        return self.watcher.observe_egress(device_id, destination, self.policy)

    def set_online(self, online: bool):
        self.online = bool(online)
        self.journal.append("connectivity", "runtime", "online" if online else "offline")

    def status(self):
        return {"owner_id": self.registry.owner_id, "online": self.online, "enrolled_devices": len(self.registry._devices), "egress_default_deny": True, "telemetry": False, "external_discovery": False}
