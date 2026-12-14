"""Transparent first-principles screening calculations for waste-heat recovery.

All power values are kW, energy values kWh, temperatures are degrees Celsius
at the API boundary, and heat capacity is kJ/(kg K). This is not a plant
controller or a substitute for calibrated measurements.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from math import isfinite


class ThermodynamicInputError(ValueError):
    """Raised when a physical input or boundary is invalid."""


def _positive(name: str, value: float, *, allow_zero: bool = False) -> float:
    if not isfinite(value) or (value < 0 if allow_zero else value <= 0):
        op = "non-negative" if allow_zero else "positive"
        raise ThermodynamicInputError(f"{name} must be finite and {op}")
    return value


def carnot_efficiency(source_c: float, sink_c: float) -> float:
    """Ideal heat-engine efficiency ceiling for source > sink."""
    if not isfinite(source_c) or not isfinite(sink_c):
        raise ThermodynamicInputError("temperatures must be finite")
    hot_k, cold_k = source_c + 273.15, sink_c + 273.15
    if hot_k <= cold_k or cold_k <= 0:
        raise ThermodynamicInputError("source must be hotter than sink")
    return 1.0 - cold_k / hot_k


def heat_exergy_kw(heat_kw: float, source_c: float, ambient_c: float) -> float:
    """Maximum work potential of isothermal heat relative to ambient."""
    _positive("heat_kw", heat_kw, allow_zero=True)
    if not isfinite(source_c) or not isfinite(ambient_c):
        raise ThermodynamicInputError("temperatures must be finite")
    source_k, ambient_k = source_c + 273.15, ambient_c + 273.15
    if source_k <= ambient_k or ambient_k <= 0:
        raise ThermodynamicInputError("source must be hotter than ambient")
    return heat_kw * (1.0 - ambient_k / source_k)


def heat_rate_kw(mass_flow_kg_s: float, cp_kj_kg_k: float,
                 delta_t_k: float) -> float:
    """Sensible heat rate: kg/s × kJ/(kg K) × K = kW."""
    _positive("mass_flow_kg_s", mass_flow_kg_s, allow_zero=True)
    _positive("cp_kj_kg_k", cp_kj_kg_k)
    _positive("delta_t_k", delta_t_k, allow_zero=True)
    return mass_flow_kg_s * cp_kj_kg_k * delta_t_k


def heat_pump_carnot_cop(source_c: float, delivery_c: float) -> float:
    """Ideal heating COP ceiling; actual COP must be lower."""
    if not isfinite(source_c) or not isfinite(delivery_c):
        raise ThermodynamicInputError("temperatures must be finite")
    source_k, delivery_k = source_c + 273.15, delivery_c + 273.15
    if delivery_k <= source_k or source_k <= 0:
        raise ThermodynamicInputError("delivery must be hotter than source")
    return delivery_k / (delivery_k - source_k)


def heat_pump_balance(source_heat_kw: float, electric_input_kw: float) -> float:
    """Ideal steady-state delivered heat from measured source heat + work."""
    _positive("source_heat_kw", source_heat_kw, allow_zero=True)
    _positive("electric_input_kw", electric_input_kw, allow_zero=True)
    return source_heat_kw + electric_input_kw


def net_electric_kw(gross_generation_kw: float,
                    parasitic_kw: float) -> float:
    """Net output; preserve negative values to expose an energy penalty."""
    _positive("gross_generation_kw", gross_generation_kw, allow_zero=True)
    _positive("parasitic_kw", parasitic_kw, allow_zero=True)
    return gross_generation_kw - parasitic_kw


def measured_cop(useful_heat_kw: float, electric_input_kw: float,
                 source_c: float, delivery_c: float) -> float:
    """Measured heating COP with a second-law sanity check."""
    _positive("useful_heat_kw", useful_heat_kw)
    _positive("electric_input_kw", electric_input_kw)
    ceiling = heat_pump_carnot_cop(source_c, delivery_c)
    cop = useful_heat_kw / electric_input_kw
    if cop > ceiling * 1.02:  # small allowance for meter uncertainty only
        raise ThermodynamicInputError("measured COP exceeds Carnot ceiling")
    return cop


@dataclass(frozen=True)
class MeterSample:
    timestamp: datetime
    cumulative_kwh: float

    def __post_init__(self) -> None:
        if self.timestamp.tzinfo is None or self.timestamp.utcoffset() is None:
            raise ThermodynamicInputError("timestamp must be timezone-aware")
        _positive("cumulative_kwh", self.cumulative_kwh, allow_zero=True)


def interval_energy_kwh(previous: MeterSample, current: MeterSample) -> float:
    """Difference of cumulative meter readings; rejects resets/reordering."""
    if current.timestamp <= previous.timestamp:
        raise ThermodynamicInputError("timestamps must increase")
    delta = current.cumulative_kwh - previous.cumulative_kwh
    if delta < 0:
        raise ThermodynamicInputError("cumulative meter must not decrease")
    return delta
