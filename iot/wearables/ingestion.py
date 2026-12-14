"""Consent-gated, local-only wearable sample normalization.

No BLE scanning, network access, persistence, telemetry, or clinical decision logic.
The host application supplies GATT values after its own local BLE read.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Mapping

GATT_METRICS: Mapping[str, tuple[str, str, float, float]] = {
    "00002a37-0000-1000-8000-00805f9b34fb": ("heart_rate", "bpm", 20.0, 250.0),
    "00002a5f-0000-1000-8000-00805f9b34fb": ("spo2", "%", 50.0, 100.0),
    "00002a6e-0000-1000-8000-00805f9b34fb": ("temperature", "degC", 0.0, 60.0),
}
METRIC_BOUNDS = {
    "heart_rate": ("bpm", 20.0, 250.0),
    "spo2": ("%", 50.0, 100.0),
    "temperature": ("degC", 0.0, 60.0),
    "steps": ("count", 0.0, 10_000_000.0),
}


class ConsentError(PermissionError):
    """Exact device/metric/purpose consent is absent or revoked."""


class SampleValidationError(ValueError):
    """Unsupported or malformed sample."""


@dataclass(frozen=True)
class ConsentGrant:
    grant_id: str
    device_id: str
    owner_attested: bool
    metrics: frozenset[str]
    purpose: str
    granted_at: str
    revoked: bool = False

    def permits(self, device_id: str, metric: str, purpose: str) -> bool:
        return (self.owner_attested and not self.revoked
                and self.device_id == device_id and metric in self.metrics
                and self.purpose == purpose)


@dataclass(frozen=True)
class WearableSample:
    device_id: str
    metric: str
    value: float
    unit: str
    observed_at: str
    consent_grant_id: str
    source: str = "ble_gatt"
    research_only: bool = True


class WearableIngestor:
    def __init__(self, grants: Mapping[str, ConsentGrant]):
        self._grants = grants

    def ingest_gatt_value(self, *, device_id: str, characteristic_uuid: str,
                          value: float, observed_at: str, grant_id: str,
                          purpose: str = "personal_wellness_research") -> WearableSample:
        grant = self._grants.get(grant_id)
        metric_info = GATT_METRICS.get(characteristic_uuid.lower())
        if metric_info is None:
            raise SampleValidationError("unmapped GATT characteristic")
        metric, unit, minimum, maximum = metric_info
        if grant is None or not grant.permits(device_id, metric, purpose):
            raise ConsentError("missing, mismatched, or revoked consent")
        try:
            numeric = float(value)
            timestamp = datetime.fromisoformat(observed_at.replace("Z", "+00:00"))
        except (TypeError, ValueError) as exc:
            raise SampleValidationError("invalid value or ISO-8601 timestamp") from exc
        if not (minimum <= numeric <= maximum):
            raise SampleValidationError("value outside engineering bounds")
        if timestamp.tzinfo is None:
            raise SampleValidationError("timestamp must include timezone")
        return WearableSample(device_id, metric, numeric, unit,
                              timestamp.astimezone(timezone.utc).isoformat(),
                              grant.grant_id)


def normalize_vendor_metric(metric: str, value: float, observed_at: str, *,
                            device_id: str, grant: ConsentGrant) -> WearableSample:
    bounds = METRIC_BOUNDS.get(metric)
    if bounds is None:
        raise SampleValidationError("unknown metric")
    unit, minimum, maximum = bounds
    if not grant.permits(device_id, metric, "personal_wellness_research"):
        raise ConsentError("missing, mismatched, or revoked consent")
    try:
        numeric = float(value)
        timestamp = datetime.fromisoformat(observed_at.replace("Z", "+00:00"))
    except (TypeError, ValueError) as exc:
        raise SampleValidationError("invalid value or timestamp") from exc
    if not (minimum <= numeric <= maximum) or timestamp.tzinfo is None:
        raise SampleValidationError("value bounds or timezone validation failed")
    return WearableSample(device_id, metric, numeric, unit,
                          timestamp.astimezone(timezone.utc).isoformat(),
                          grant.grant_id)
