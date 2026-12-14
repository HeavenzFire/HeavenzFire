"""Thermal recovery estimates; no plumbing or HVAC actuation."""
from .models import ThermalStream

# Approximate specific heat of water: 4.186 kJ/(kg K), density ~1 kg/L.
WATER_KWH_PER_LITRE_C = 4.186 / 3600.0


def recoverable_heat_kwh(stream: ThermalStream, duration_hours: float) -> float:
    """Estimate recoverable sensible heat for a water-like stream.

    This is a theoretical upper estimate multiplied by a user-supplied efficiency.
    It excludes exchanger losses not represented by that efficiency, pumping energy,
    fouling, storage losses, hygiene constraints, and temperature/pressure limits.
    """
    if duration_hours < 0:
        raise ValueError("duration_hours must be non-negative")
    litres = stream.flow_lpm * 60.0 * duration_hours
    return litres * stream.delta_t_c * WATER_KWH_PER_LITRE_C * stream.recovery_efficiency
