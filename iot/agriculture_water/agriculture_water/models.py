"""Validated sensor domain models; values are SI units unless stated."""

from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class SensorReading:
    device_id: str
    sequence: int
    observed_at: int
    soil_moisture_pct: Optional[float] = None
    soil_temperature_c: Optional[float] = None
    tank_level_pct: Optional[float] = None
    flow_lpm: Optional[float] = None
    pressure_kpa: Optional[float] = None
    rain_mm: Optional[float] = None

    def __post_init__(self) -> None:
        if not self.device_id or len(self.device_id) > 64:
            raise ValueError("device_id must contain 1..64 characters")
        if not self.device_id.isascii() or any(ord(c) < 33 or ord(c) > 126 for c in self.device_id):
            raise ValueError("device_id must be printable ASCII without spaces")
        if isinstance(self.sequence, bool) or not isinstance(self.sequence, int) or self.sequence < 0:
            raise ValueError("sequence must be a non-negative integer")
        if isinstance(self.observed_at, bool) or not isinstance(self.observed_at, int) or self.observed_at < 0:
            raise ValueError("observed_at must be a non-negative Unix timestamp")

        bounds = {
            "soil_moisture_pct": (0.0, 100.0),
            "soil_temperature_c": (-50.0, 100.0),
            "tank_level_pct": (0.0, 100.0),
            "flow_lpm": (0.0, 100000.0),
            "pressure_kpa": (0.0, 1000000.0),
            "rain_mm": (0.0, 10000.0),
        }
        for name, (low, high) in bounds.items():
            value = getattr(self, name)
            if value is None:
                continue
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                raise ValueError(f"{name} must be numeric")
            if not low <= float(value) <= high:
                raise ValueError(f"{name} outside supported range [{low}, {high}]")
