"""Deterministic irrigation recommendations; no actuator control."""

from dataclasses import dataclass
from typing import List

from .models import SensorReading


@dataclass(frozen=True)
class IrrigationPolicy:
    dry_below_pct: float = 25.0
    tank_low_below_pct: float = 15.0
    pressure_low_below_kpa: float = 80.0
    pressure_high_above_kpa: float = 600.0
    rain_inhibit_mm: float = 2.0

    def __post_init__(self) -> None:
        if not 0 <= self.dry_below_pct <= 100:
            raise ValueError("dry_below_pct must be 0..100")
        if not 0 <= self.tank_low_below_pct <= 100:
            raise ValueError("tank_low_below_pct must be 0..100")
        if self.pressure_low_below_kpa < 0 or self.pressure_high_above_kpa <= self.pressure_low_below_kpa:
            raise ValueError("pressure thresholds are inconsistent")
        if self.rain_inhibit_mm < 0:
            raise ValueError("rain_inhibit_mm cannot be negative")


@dataclass(frozen=True)
class Decision:
    recommendation: str
    alerts: tuple[str, ...]


def evaluate_reading(reading: SensorReading, policy: IrrigationPolicy = IrrigationPolicy()) -> Decision:
    alerts: List[str] = []
    if reading.tank_level_pct is not None and reading.tank_level_pct < policy.tank_low_below_pct:
        alerts.append("WATER_TANK_LOW")
    if reading.pressure_kpa is not None:
        if reading.pressure_kpa < policy.pressure_low_below_kpa:
            alerts.append("WATER_PRESSURE_LOW")
        elif reading.pressure_kpa > policy.pressure_high_above_kpa:
            alerts.append("WATER_PRESSURE_HIGH")
    if reading.flow_lpm is not None and reading.flow_lpm > 0 and reading.pressure_kpa == 0:
        alerts.append("FLOW_WITH_ZERO_PRESSURE")

    if reading.soil_moisture_pct is None:
        return Decision("INSUFFICIENT_SOIL_DATA", tuple(alerts))
    if reading.soil_moisture_pct >= policy.dry_below_pct:
        return Decision("NO_IRRIGATION_RECOMMENDED", tuple(alerts))
    if reading.rain_mm is not None and reading.rain_mm >= policy.rain_inhibit_mm:
        return Decision("DEFER_RAINFALL", tuple(alerts + ["RECENT_RAINFALL"]))
    if reading.tank_level_pct is not None and reading.tank_level_pct < policy.tank_low_below_pct:
        return Decision("HOLD_WATER_SHORTAGE", tuple(alerts))
    if reading.pressure_kpa is not None and not (
        policy.pressure_low_below_kpa <= reading.pressure_kpa <= policy.pressure_high_above_kpa
    ):
        return Decision("HOLD_PRESSURE_OUT_OF_RANGE", tuple(alerts))
    return Decision("IRRIGATION_REVIEW_REQUIRED", tuple(alerts))
