"""Deterministic, local-only HVAC decision support.

This module computes bounded recommendations. It does not connect to equipment,
open sockets, publish telemetry, or actuate relays. A separate, independently
validated hardware safety controller must enforce equipment protections.
"""
from __future__ import annotations

from dataclasses import dataclass
import math
from typing import Mapping, Optional


@dataclass(frozen=True)
class SensorReading:
    value: float
    observed_at: float
    valid: bool = True

    def is_fresh(self, now: float, max_age_seconds: float) -> bool:
        return (
            self.valid and math.isfinite(self.value)
            and math.isfinite(self.observed_at) and math.isfinite(now)
            and 0 <= now - self.observed_at <= max_age_seconds
        )


@dataclass(frozen=True)
class ClimatePolicy:
    occupied_heat_c: float = 20.0
    occupied_cool_c: float = 25.0
    vacant_heat_c: float = 17.0
    vacant_cool_c: float = 28.0
    equipment_min_c: float = 10.0
    equipment_max_c: float = 32.0
    freeze_protect_c: float = 7.0
    max_sensor_age_seconds: float = 300.0
    co2_alert_ppm: float = 1000.0
    pm25_alert_ug_m3: float = 15.0
    voc_alert_index: float = 250.0

    def __post_init__(self) -> None:
        values = (
            self.occupied_heat_c, self.occupied_cool_c, self.vacant_heat_c,
            self.vacant_cool_c, self.equipment_min_c, self.equipment_max_c,
            self.freeze_protect_c, self.max_sensor_age_seconds,
            self.co2_alert_ppm, self.pm25_alert_ug_m3, self.voc_alert_index,
        )
        if not all(math.isfinite(v) for v in values):
            raise ValueError("policy values must be finite")
        if self.equipment_min_c >= self.equipment_max_c:
            raise ValueError("equipment minimum must be below maximum")
        if self.max_sensor_age_seconds <= 0:
            raise ValueError("sensor age limit must be positive")
        if not self.equipment_min_c <= self.freeze_protect_c <= self.equipment_max_c:
            raise ValueError("freeze threshold must be inside equipment bounds")
        for heat, cool in (
            (self.occupied_heat_c, self.occupied_cool_c),
            (self.vacant_heat_c, self.vacant_cool_c),
        ):
            if heat >= cool or not self.equipment_min_c <= heat < cool <= self.equipment_max_c:
                raise ValueError("comfort setpoints must be ordered inside equipment bounds")


@dataclass(frozen=True)
class AirQualityAlert:
    sensor: str
    value: float
    threshold: float
    severity: str = "warning"


@dataclass(frozen=True)
class ClimateDecision:
    mode: str
    target_c: Optional[float]
    reason: str
    safe: bool
    alerts: tuple[AirQualityAlert, ...] = ()
    energy_saving_adjustment_c: float = 0.0


class ClimateController:
    """Calculate local climate recommendations without performing actuation."""

    def __init__(self, policy: ClimatePolicy = ClimatePolicy()) -> None:
        self.policy = policy

    def evaluate(
        self, *, now: float, indoor_c: SensorReading, occupied: bool,
        co2_ppm: Optional[SensorReading] = None,
        pm25_ug_m3: Optional[SensorReading] = None,
        voc_index: Optional[SensorReading] = None,
        outdoor_c: Optional[SensorReading] = None,
        manual_target_c: Optional[float] = None,
    ) -> ClimateDecision:
        """Return a bounded recommendation; invalid indoor data fails closed."""
        p = self.policy
        if not indoor_c.is_fresh(now, p.max_sensor_age_seconds):
            return ClimateDecision(
                "off", None, "indoor sensor missing, invalid, future-dated, or stale", False
            )

        alerts = self._air_quality_alerts(now, co2_ppm, pm25_ug_m3, voc_index)
        indoor = indoor_c.value

        # This is advisory only. Independent hardwired freeze protection is required.
        if indoor < p.freeze_protect_c:
            return ClimateDecision(
                "heat", p.freeze_protect_c,
                "freeze-risk recommendation; independent hardware protection required",
                True, alerts,
            )

        if manual_target_c is not None:
            if not math.isfinite(manual_target_c):
                return ClimateDecision("off", None, "invalid manual target", False, alerts)
            target = min(p.equipment_max_c, max(p.equipment_min_c, manual_target_c))
            reason = "bounded manual override"
            adjustment = 0.0
            if indoor < target - 0.5:
                mode = "heat"
            elif indoor > target + 0.5:
                mode = "cool"
            else:
                mode, target = "off", None
            return ClimateDecision(mode, target, reason, True, alerts, adjustment)

        heat = p.occupied_heat_c if occupied else p.vacant_heat_c
        cool = p.occupied_cool_c if occupied else p.vacant_cool_c
        if indoor < heat - 0.5:
            return ClimateDecision(
                "heat", heat, "occupied schedule" if occupied else "vacant setback",
                True, alerts,
            )
        if indoor > cool + 0.5:
            return ClimateDecision(
                "cool", cool, "occupied schedule" if occupied else "vacant setback",
                True, alerts,
            )
        return ClimateDecision("off", None, "within configured deadband", True, alerts)

    def _air_quality_alerts(self, now, co2, pm25, voc):
        p = self.policy
        alerts = []
        for name, reading, threshold in (
            ("co2_ppm", co2, p.co2_alert_ppm),
            ("pm25_ug_m3", pm25, p.pm25_alert_ug_m3),
            ("voc_index", voc, p.voc_alert_index),
        ):
            if reading is not None and reading.is_fresh(now, p.max_sensor_age_seconds):
                if reading.value >= threshold:
                    alerts.append(AirQualityAlert(name, reading.value, threshold))
        return tuple(alerts)

    @staticmethod
    def validate_sensor_bundle(
        readings: Mapping[str, SensorReading], *, now: float, max_age_seconds: float
    ) -> dict[str, str]:
        """Return deterministic per-sensor status for diagnostics."""
        return {
            name: ("fresh" if reading.is_fresh(now, max_age_seconds) else "invalid_or_stale")
            for name, reading in sorted(readings.items())
        }
