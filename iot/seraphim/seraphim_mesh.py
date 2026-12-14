"""Local-only, consent-gated sensor watcher mesh.

This module accepts readings from caller-owned adapters. It does not discover,
commission, scan, or contact devices and contains no network transport.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
from threading import RLock
from typing import Callable, Iterable, Mapping

SENSORS = frozenset({"temperature_c", "air_quality_index", "motion", "energy_w"})


class ScopeError(PermissionError):
    """Raised when an event is not explicitly authorized for this installation."""


class ConsentError(PermissionError):
    """Raised when device/sensor consent is absent or has been revoked."""


@dataclass(frozen=True)
class Reading:
    device_id: str
    sensor: str
    value: float | bool
    observed_at: datetime
    origin: str

    def validate(self) -> None:
        if not self.device_id or not self.origin:
            raise ValueError("device_id and origin are required")
        if self.sensor not in SENSORS:
            raise ValueError(f"unsupported sensor: {self.sensor}")
        if self.observed_at.tzinfo is None or self.observed_at.utcoffset() is None:
            raise ValueError("observed_at must be timezone-aware")
        if self.sensor == "motion":
            if type(self.value) is not bool:
                raise ValueError("motion value must be boolean")
        elif isinstance(self.value, bool) or not isinstance(self.value, (int, float)):
            raise ValueError("numeric sensor value required")
        elif not float("-inf") < float(self.value) < float("inf"):
            raise ValueError("sensor value must be finite")


@dataclass(frozen=True)
class WatcherRule:
    watcher_id: str
    level: str
    # sensor -> (operator, threshold); operators are deliberately bounded.
    thresholds: Mapping[str, tuple[str, float | bool]]

    def __post_init__(self) -> None:
        if self.level not in {"device", "room", "site", "system"}:
            raise ValueError("watcher level must be device, room, site, or system")
        if not self.watcher_id:
            raise ValueError("watcher_id is required")
        for sensor, rule in self.thresholds.items():
            if sensor not in SENSORS or len(rule) != 2 or rule[0] not in {"gt", "gte", "lt", "lte", "eq"}:
                raise ValueError("invalid watcher threshold")
            if sensor == "motion" and rule[0] != "eq":
                raise ValueError("motion supports eq only")


class HashChainLedger:
    """Append-only JSONL evidence ledger. Caller chooses a local filesystem path."""

    def __init__(self, path: str | Path):
        self.path = Path(path)
        self._lock = RLock()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._previous = self._last_digest()

    def _last_digest(self) -> str:
        if not self.path.exists():
            return "0" * 64
        last = None
        with self.path.open("r", encoding="utf-8") as stream:
            for line in stream:
                if line.strip():
                    last = json.loads(line)
        if last is None:
            return "0" * 64
        body = {k: v for k, v in last.items() if k != "digest"}
        expected = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        if last.get("digest") != expected:
            raise ValueError("ledger integrity check failed")
        return expected

    def append(self, record: Mapping[str, object]) -> str:
        with self._lock:
            body = {"previous": self._previous, **record}
            digest = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
            entry = {**body, "digest": digest}
            with self.path.open("a", encoding="utf-8") as stream:
                stream.write(json.dumps(entry, sort_keys=True, separators=(",", ":")) + "\n")
                stream.flush()
            self._previous = digest
            return digest


class SeraphimMesh:
    """Hierarchical watchers for explicitly enrolled devices; outbound is impossible."""

    def __init__(
        self,
        owned_devices: Mapping[str, Iterable[str]],
        ledger: HashChainLedger,
        watchers: Iterable[WatcherRule],
        alert_sink: Callable[[Mapping[str, object]], None] | None = None,
    ):
        # Explicit device -> permitted origin allowlist. No wildcard origins.
        self._owned = {device: frozenset(origins) for device, origins in owned_devices.items()}
        if not self._owned or any(not origins for origins in self._owned.values()):
            raise ValueError("each enrolled device requires at least one explicit origin")
        self._consent: set[tuple[str, str]] = set()
        self._ledger = ledger
        self._watchers = tuple(watchers)
        self._alert_sink = alert_sink
        self._lock = RLock()

    def grant_consent(self, device_id: str, sensor: str) -> None:
        if device_id not in self._owned or sensor not in SENSORS:
            raise ScopeError("device or sensor is outside the enrolled scope")
        with self._lock:
            self._consent.add((device_id, sensor))

    def revoke_consent(self, device_id: str, sensor: str) -> None:
        with self._lock:
            self._consent.discard((device_id, sensor))

    @staticmethod
    def _matches(value: float | bool, operator: str, threshold: float | bool) -> bool:
        return {
            "gt": lambda: value > threshold,
            "gte": lambda: value >= threshold,
            "lt": lambda: value < threshold,
            "lte": lambda: value <= threshold,
            "eq": lambda: value == threshold,
        }[operator]()

    def ingest(self, reading: Reading) -> list[dict[str, object]]:
        reading.validate()
        with self._lock:
            origins = self._owned.get(reading.device_id)
            if origins is None or reading.origin not in origins:
                raise ScopeError("device/origin is not explicitly enrolled")
            if (reading.device_id, reading.sensor) not in self._consent:
                raise ConsentError("sensor consent is not active")

            alerts: list[dict[str, object]] = []
            for watcher in self._watchers:
                rule = watcher.thresholds.get(reading.sensor)
                if rule is None or not self._matches(reading.value, rule[0], rule[1]):
                    continue
                # Do not persist origin, network identifiers, names, or unrelated readings.
                alert: dict[str, object] = {
                    "kind": "sensor_threshold",
                    "watcher_id": watcher.watcher_id,
                    "hierarchy_level": watcher.level,
                    "device_id": reading.device_id,
                    "sensor": reading.sensor,
                    "value": reading.value,
                    "observed_at": reading.observed_at.astimezone(timezone.utc).isoformat(),
                }
                alert["ledger_digest"] = self._ledger.append(alert)
                alerts.append(alert)
                if self._alert_sink is not None:
                    self._alert_sink(dict(alert))
            return alerts
