"""Consent-gated, local-only environment perception primitives.

This module deliberately does not implement a camera, screen-capture, network,
analytics, or model runtime. Hardware/model adapters are injected by the host.
Raw frames are passed directly to an in-process processor and are never stored
or emitted by this module. The host must provide an explicit, visible consent UI.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
import math
import secrets
from typing import Callable, Iterable, Mapping

ALLOWED_SCOPES = frozenset({"camera", "screen", "microphone", "room_sensors"})


class PrivacyError(PermissionError):
    """An operation was attempted without valid, scope-specific consent."""


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


@dataclass(frozen=True, slots=True)
class ConsentGrant:
    """Ephemeral consent for one capture scope; never persisted by this module."""
    token: str
    scope: str
    granted_at: datetime
    expires_at: datetime

    @classmethod
    def issue(cls, scope: str, *, duration_seconds: int = 300,
              now: datetime | None = None) -> "ConsentGrant":
        if scope not in ALLOWED_SCOPES:
            raise ValueError(f"unsupported consent scope: {scope}")
        if not 1 <= duration_seconds <= 3600:
            raise ValueError("consent duration must be between 1 and 3600 seconds")
        granted = now or _utcnow()
        return cls(secrets.token_urlsafe(24), scope, granted,
                   granted + timedelta(seconds=duration_seconds))

    def valid_for(self, scope: str, *, now: datetime | None = None) -> bool:
        current = now or _utcnow()
        return self.scope == scope and self.granted_at <= current < self.expires_at


@dataclass(frozen=True, slots=True)
class SceneObject:
    object_id: str
    label: str
    position_m: tuple[float, float, float]
    dimensions_m: tuple[float, float, float] | None = None
    confidence: float = 1.0
    source: str = "manual"
    observed_at: datetime = field(default_factory=_utcnow)

    def __post_init__(self) -> None:
        if not self.object_id.strip() or not self.label.strip():
            raise ValueError("object_id and label are required")
        if len(self.position_m) != 3 or not all(math.isfinite(v) for v in self.position_m):
            raise ValueError("position_m must contain three finite coordinates")
        if self.dimensions_m is not None and (
            len(self.dimensions_m) != 3 or
            not all(math.isfinite(v) and v >= 0 for v in self.dimensions_m)
        ):
            raise ValueError("dimensions_m must contain three finite non-negative values")
        if not 0.0 <= self.confidence <= 1.0:
            raise ValueError("confidence must be in [0, 1]")


@dataclass(frozen=True, slots=True)
class Observation:
    source: str
    captured_at: datetime
    objects: tuple[SceneObject, ...] = ()
    lighting_lux: float | None = None
    temperature_c: float | None = None
    occupancy: str = "unknown"
    metadata: Mapping[str, str] = field(default_factory=dict)

    def __post_init__(self) -> None:
        if self.lighting_lux is not None and (not math.isfinite(self.lighting_lux) or self.lighting_lux < 0):
            raise ValueError("lighting_lux must be finite and non-negative")
        if self.temperature_c is not None and not math.isfinite(self.temperature_c):
            raise ValueError("temperature_c must be finite")
        if self.occupancy not in {"occupied", "unoccupied", "unknown"}:
            raise ValueError("invalid occupancy state")


@dataclass(slots=True)
class EnvironmentState:
    room_id: str
    lighting_lux: float | None = None
    temperature_c: float | None = None
    occupancy: str = "unknown"
    objects: dict[str, SceneObject] = field(default_factory=dict)
    last_observed_at: datetime | None = None
    revision: int = 0

    def apply(self, observation: Observation) -> None:
        if self.last_observed_at and observation.captured_at < self.last_observed_at:
            raise ValueError("stale observations cannot overwrite newer environment state")
        if observation.lighting_lux is not None:
            self.lighting_lux = observation.lighting_lux
        if observation.temperature_c is not None:
            self.temperature_c = observation.temperature_c
        if observation.occupancy != "unknown":
            self.occupancy = observation.occupancy
        for item in observation.objects:
            self.objects[item.object_id] = item
        self.last_observed_at = observation.captured_at
        self.revision += 1

    def to_oasis_payload(self) -> dict[str, object]:
        """Return metadata-only scene state suitable for the local OASIS UI."""
        return {
            "schema": "heavenzfire.azazel.environment.v1",
            "room_id": self.room_id,
            "revision": self.revision,
            "lighting_lux": self.lighting_lux,
            "temperature_c": self.temperature_c,
            "occupancy": self.occupancy,
            "last_observed_at": self.last_observed_at.isoformat() if self.last_observed_at else None,
            "objects": [
                {"object_id": x.object_id, "label": x.label,
                 "position_m": list(x.position_m),
                 "dimensions_m": list(x.dimensions_m) if x.dimensions_m else None,
                 "confidence": x.confidence, "source": x.source,
                 "observed_at": x.observed_at.isoformat()}
                for x in sorted(self.objects.values(), key=lambda obj: obj.object_id)
            ],
            "privacy": {"network_access": False, "telemetry": False,
                        "raw_frames_persisted": False},
        }


class SpatialMemory:
    """Bounded, explicit scene memory; no image/frame storage."""
    def __init__(self, capacity: int = 2048):
        if capacity < 1:
            raise ValueError("capacity must be positive")
        self.capacity = capacity
        self._objects: dict[str, SceneObject] = {}

    def remember(self, objects: Iterable[SceneObject]) -> None:
        for item in objects:
            self._objects[item.object_id] = item
            if len(self._objects) > self.capacity:
                oldest = min(self._objects, key=lambda key: self._objects[key].observed_at)
                del self._objects[oldest]

    def get(self, object_id: str) -> SceneObject | None:
        return self._objects.get(object_id)

    def snapshot(self) -> tuple[SceneObject, ...]:
        return tuple(sorted(self._objects.values(), key=lambda item: item.object_id))


class PerceptionEngine:
    """Fuse adapter-produced observations into durable metadata state.

    `frame_processor` must be a local callable. It receives an ephemeral frame
    and returns an Observation. This engine does not inspect, serialize, log,
    cache, or persist the frame. The caller owns capture UI and device release.
    """
    def __init__(self, room_id: str, *, memory_capacity: int = 2048):
        if not room_id.strip():
            raise ValueError("room_id is required")
        self.state = EnvironmentState(room_id=room_id)
        self.memory = SpatialMemory(memory_capacity)

    def observe(self, observation: Observation) -> dict[str, object]:
        self.state.apply(observation)
        self.memory.remember(observation.objects)
        return self.state.to_oasis_payload()

    def process_frame(self, frame: object, *, grant: ConsentGrant,
                      scope: str, frame_processor: Callable[[object], Observation]) -> dict[str, object]:
        if scope not in {"camera", "screen"} or not grant.valid_for(scope):
            raise PrivacyError(f"valid explicit {scope} consent is required")
        # Keep the frame on the stack only; do not log or retain it.
        observation = frame_processor(frame)
        if observation.source != scope:
            raise ValueError("processor observation source must match consent scope")
        return self.observe(observation)


def validate_local_origin(origin: str) -> bool:
    """Accept only loopback origins for local UI/API adapters."""
    from urllib.parse import urlparse
    parsed = urlparse(origin)
    host = (parsed.hostname or "").lower()
    return parsed.scheme in {"http", "https"} and host in {"localhost", "127.0.0.1", "::1"}
