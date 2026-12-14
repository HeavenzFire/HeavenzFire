"""Pure calculations for a single timestamped power snapshot."""
from dataclasses import dataclass
from .models import EnergySnapshot


@dataclass(frozen=True)
class PowerBalance:
    solar_surplus_w: float
    residual_grid_import_w: float
    residual_grid_export_w: float
    balance_error_w: float


def power_balance(snapshot: EnergySnapshot) -> PowerBalance:
    """Compute balance residual without asserting a physical wiring topology."""
    supply = snapshot.solar_w + snapshot.grid_import_w + snapshot.battery_discharge_w
    demand = snapshot.home_load_w + snapshot.grid_export_w + snapshot.battery_charge_w
    error = supply - demand
    # Positive residual is potential surplus; negative residual is an unexplained deficit.
    return PowerBalance(
        solar_surplus_w=max(0.0, snapshot.solar_w - snapshot.home_load_w),
        residual_grid_import_w=max(0.0, -error),
        residual_grid_export_w=max(0.0, error),
        balance_error_w=error,
    )


def usable_battery_energy_wh(snapshot: EnergySnapshot) -> float:
    """Energy above configured reserve; returns zero if battery telemetry is absent."""
    if snapshot.battery_soc_pct is None or snapshot.battery_capacity_wh is None:
        return 0.0
    usable_pct = max(0.0, snapshot.battery_soc_pct - snapshot.battery_reserve_pct)
    return snapshot.battery_capacity_wh * usable_pct / 100.0


def autonomy_hours(snapshot: EnergySnapshot, essential_load_w: float) -> float:
    """Conservative reserve-limited autonomy estimate; zero for missing/zero load."""
    if essential_load_w <= 0:
        return 0.0
    return usable_battery_energy_wh(snapshot) / essential_load_w
