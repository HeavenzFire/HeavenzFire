"""Validated vendor-neutral energy telemetry models (no I/O)."""
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional


def _finite_nonnegative(name: str, value: float) -> None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TypeError(f"{name} must be numeric")
    if value < 0 or value == float("inf") or value != value:
        raise ValueError(f"{name} must be finite and non-negative")


@dataclass(frozen=True)
class EnergySnapshot:
    """Instantaneous AC-side power readings in watts; import/export are exclusive."""
    timestamp: datetime
    solar_w: float
    home_load_w: float
    grid_import_w: float = 0.0
    grid_export_w: float = 0.0
    battery_charge_w: float = 0.0
    battery_discharge_w: float = 0.0
    battery_soc_pct: Optional[float] = None
    battery_capacity_wh: Optional[float] = None
    battery_reserve_pct: float = 20.0

    def __post_init__(self):
        if self.timestamp.tzinfo is None or self.timestamp.utcoffset() is None:
            raise ValueError("timestamp must be timezone-aware")
        for name in ("solar_w", "home_load_w", "grid_import_w", "grid_export_w",
                     "battery_charge_w", "battery_discharge_w"):
            _finite_nonnegative(name, getattr(self, name))
        if self.grid_import_w and self.grid_export_w:
            raise ValueError("grid import and export cannot both be positive")
        if self.battery_charge_w and self.battery_discharge_w:
            raise ValueError("battery cannot charge and discharge simultaneously")
        for name in ("battery_soc_pct", "battery_reserve_pct"):
            value = getattr(self, name)
            if value is not None and (isinstance(value, bool) or not 0 <= value <= 100):
                raise ValueError(f"{name} must be between 0 and 100")
        if self.battery_capacity_wh is not None:
            _finite_nonnegative("battery_capacity_wh", self.battery_capacity_wh)
        if (self.battery_soc_pct is None) != (self.battery_capacity_wh is None):
            raise ValueError("SOC and battery capacity must be supplied together")


@dataclass(frozen=True)
class FlexibleLoad:
    """A proposed shiftable load; duration and power are planning inputs, not commands."""
    name: str
    power_w: float
    duration_hours: float
    critical: bool = False

    def __post_init__(self):
        if not self.name.strip():
            raise ValueError("load name is required")
        _finite_nonnegative("power_w", self.power_w)
        _finite_nonnegative("duration_hours", self.duration_hours)
        if self.duration_hours == 0:
            raise ValueError("duration_hours must be positive")


@dataclass(frozen=True)
class ThermalStream:
    """Water-like heat stream: flow in litres/minute, temperature drop in Celsius."""
    flow_lpm: float
    delta_t_c: float
    recovery_efficiency: float = 0.5

    def __post_init__(self):
        _finite_nonnegative("flow_lpm", self.flow_lpm)
        _finite_nonnegative("delta_t_c", self.delta_t_c)
        if not 0 <= self.recovery_efficiency <= 1:
            raise ValueError("recovery_efficiency must be between 0 and 1")
