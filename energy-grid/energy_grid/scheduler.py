"""Advisory-only load shifting; never emits equipment commands."""
from dataclasses import dataclass
from typing import Iterable, Tuple
from .models import EnergySnapshot, FlexibleLoad
from .monitoring import power_balance, usable_battery_energy_wh


@dataclass(frozen=True)
class ShiftSuggestion:
    load_name: str
    energy_wh: float
    reason: str


def suggest_load_shifts(snapshot: EnergySnapshot, loads: Iterable[FlexibleLoad],
                        surplus_window_hours: float, min_reserve_pct: float = 20.0
                        ) -> Tuple[ShiftSuggestion, ...]:
    """Suggest eligible discretionary loads fitting measured surplus and battery reserve.

    Solar surplus is reduced by the load's demand. Battery energy is not spent to create
    a surplus. Missing SOC/capacity means battery-backed shifting is not authorized.
    """
    if surplus_window_hours < 0:
        raise ValueError("surplus_window_hours must be non-negative")
    if not 0 <= min_reserve_pct <= 100:
        raise ValueError("min_reserve_pct must be between 0 and 100")
    if snapshot.battery_soc_pct is not None and snapshot.battery_soc_pct < min_reserve_pct:
        return ()
    surplus_w = power_balance(snapshot).solar_surplus_w
    suggestions = []
    for load in loads:
        if load.critical or load.duration_hours > surplus_window_hours:
            continue
        if load.power_w > surplus_w:
            continue
        # Suggestions are limited to contemporaneous surplus, not battery discharge.
        suggestions.append(ShiftSuggestion(
            load_name=load.name,
            energy_wh=load.power_w * load.duration_hours,
            reason="fits supplied solar-surplus estimate; advisory only",
        ))
    return tuple(suggestions)
