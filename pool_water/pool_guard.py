"""IOT-23 local-only pool/water safety decision core.

Advisory and fail-closed. No sockets, MQTT publish, CoAP requests, chemical
dosing, or direct equipment control. Listed physical interlocks remain mandatory.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
import json
from typing import Any


class Transport(str, Enum):
    MQTT = "mqtt"
    COAP = "coap"


@dataclass(frozen=True)
class Reading:
    value: float
    observed_at: datetime


@dataclass(frozen=True)
class PoolSnapshot:
    observed_at: datetime
    water_temp_c: Reading | None = None
    air_temp_c: Reading | None = None
    ph: Reading | None = None
    free_chlorine_ppm: Reading | None = None
    water_level_pct: Reading | None = None
    leak_detected: bool | None = None
    pump_running: bool | None = None
    flow_proven: bool | None = None
    heater_fault: bool | None = None


@dataclass(frozen=True)
class Policy:
    max_sensor_age_seconds: int = 120
    freeze_threshold_c: float = 3.0
    min_water_level_pct: float = 20.0
    ph_min: float = 7.2
    ph_max: float = 7.8
    chlorine_min_ppm: float = 1.0
    chlorine_max_ppm: float = 4.0
    egress_allowlist: tuple[str, ...] = ()


@dataclass(frozen=True)
class Decision:
    status: str
    pump_recommendation: str
    heater_enable_permitted: bool
    chemistry_dosing_permitted: bool
    remote_actuation_permitted: bool
    alerts: tuple[str, ...]
    inhibits: tuple[str, ...]


def _fresh(reading: Reading | None, now: datetime, max_age: int) -> bool:
    if reading is None or reading.observed_at.tzinfo is None:
        return False
    age = (now - reading.observed_at).total_seconds()
    return 0 <= age <= max_age


def evaluate(snapshot: PoolSnapshot, policy: Policy = Policy()) -> Decision:
    now = snapshot.observed_at
    alerts: list[str] = []
    inhibits: list[str] = []
    if now.tzinfo is None:
        return Decision("FAULT", "NO_AUTOMATION", False, False, False,
                        ("snapshot_time_invalid",), ("invalid_clock",))

    for name in ("water_temp_c", "air_temp_c", "ph", "free_chlorine_ppm", "water_level_pct"):
        reading = getattr(snapshot, name)
        if reading is not None and not _fresh(reading, now, policy.max_sensor_age_seconds):
            inhibits.append(f"stale_or_invalid:{name}")

    level = snapshot.water_level_pct
    if not _fresh(level, now, policy.max_sensor_age_seconds):
        inhibits.append("water_level_unverified")
    elif not 0 <= level.value <= 100:
        inhibits.append("water_level_out_of_range")
    elif level.value < policy.min_water_level_pct:
        inhibits.append("low_water_level")

    if snapshot.leak_detected is True:
        inhibits.append("leak_detected")
        alerts.append("leak_detected")
    elif snapshot.leak_detected is None:
        inhibits.append("leak_status_unverified")

    if snapshot.heater_fault is True:
        inhibits.append("heater_fault")
    elif snapshot.heater_fault is None:
        inhibits.append("heater_fault_status_unverified")

    flow_ok = snapshot.pump_running is True and snapshot.flow_proven is True
    if snapshot.pump_running is not True:
        inhibits.append("pump_not_confirmed_running")
    if snapshot.flow_proven is not True:
        inhibits.append("flow_not_proven")

    if snapshot.air_temp_c and _fresh(snapshot.air_temp_c, now, policy.max_sensor_age_seconds):
        if snapshot.air_temp_c.value <= policy.freeze_threshold_c:
            alerts.append("freeze_risk")
            if (snapshot.leak_detected is False and level is not None
                    and _fresh(level, now, policy.max_sensor_age_seconds)
                    and level.value >= policy.min_water_level_pct):
                pump_recommendation = "FREEZE_CIRCULATION_RECOMMENDED_REQUIRES_LOCAL_OPERATOR"
            else:
                pump_recommendation = "FREEZE_RISK_OPERATOR_INSPECTION_NO_AUTOMATION"
        else:
            pump_recommendation = "NO_CHANGE"
    else:
        inhibits.append("freeze_sensor_unverified")
        pump_recommendation = "NO_AUTOMATION_SENSOR_UNVERIFIED"

    for name, low, high in (("ph", policy.ph_min, policy.ph_max),
                            ("free_chlorine_ppm", policy.chlorine_min_ppm, policy.chlorine_max_ppm)):
        reading = getattr(snapshot, name)
        if not _fresh(reading, now, policy.max_sensor_age_seconds):
            inhibits.append(f"chemistry_unverified:{name}")
        elif not low <= reading.value <= high:
            alerts.append(f"chemistry_out_of_range:{name}")

    heater_ok = (not inhibits and flow_ok and snapshot.leak_detected is False
                 and snapshot.heater_fault is False and level is not None
                 and _fresh(level, now, policy.max_sensor_age_seconds)
                 and level.value >= policy.min_water_level_pct)
    return Decision(
        status="INHIBITED" if inhibits else ("ALERT" if alerts else "READY"),
        pump_recommendation=pump_recommendation,
        heater_enable_permitted=heater_ok,
        chemistry_dosing_permitted=False,
        remote_actuation_permitted=False,
        alerts=tuple(sorted(set(alerts))),
        inhibits=tuple(sorted(set(inhibits))),
    )


_ALLOWED_FIELDS = {
    "water_temp_c", "air_temp_c", "ph", "free_chlorine_ppm",
    "water_level_pct", "leak_detected", "pump_running", "flow_proven", "heater_fault",
}


def parse_inbound(transport: Transport, resource: str, payload: bytes) -> dict[str, Any]:
    """Parse allowlisted sensor data only; command-shaped resources are rejected."""
    if not isinstance(transport, Transport):
        raise ValueError("unsupported_transport")
    if not isinstance(resource, str) or not resource.startswith("pool/telemetry/"):
        raise ValueError("resource_not_allowlisted")
    field_name = resource.removeprefix("pool/telemetry/")
    if field_name not in _ALLOWED_FIELDS or "/" in field_name:
        raise ValueError("field_not_allowlisted")
    if len(payload) > 4096:
        raise ValueError("payload_too_large")
    try:
        value = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("invalid_payload") from exc
    if isinstance(value, bool):
        if field_name not in {"leak_detected", "pump_running", "flow_proven", "heater_fault"}:
            raise ValueError("boolean_not_valid_for_sensor")
    elif isinstance(value, (int, float)):
        if not float("-inf") < float(value) < float("inf"):
            raise ValueError("non_finite_value")
    else:
        raise ValueError("scalar_value_required")
    return {field_name: value}


def authorize_egress(destination: str, policy: Policy = Policy()) -> bool:
    """Default-deny. This package contains no network client."""
    return destination in policy.egress_allowlist


class SeraphimWatcher:
    """Deterministic local evaluator; caller supplies snapshots, no background IO."""
    def __init__(self, policy: Policy = Policy()):
        self.policy = policy

    def inspect(self, snapshot: PoolSnapshot) -> Decision:
        return evaluate(snapshot, self.policy)
