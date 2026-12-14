import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from energy_grid.models import EnergySnapshot, FlexibleLoad, ThermalStream
from energy_grid.monitoring import power_balance, usable_battery_energy_wh, autonomy_hours
from energy_grid.scheduler import suggest_load_shifts
from energy_grid.heat_reuse import recoverable_heat_kwh


def snapshot(**kwargs):
    base = dict(timestamp=datetime(2026, 12, 14, tzinfo=timezone.utc),
                solar_w=1500, home_load_w=800, battery_soc_pct=70,
                battery_capacity_wh=10000, battery_reserve_pct=20)
    base.update(kwargs)
    return EnergySnapshot(**base)


class ModelSafetyTests(unittest.TestCase):
    def test_rejects_naive_timestamp(self):
        with self.assertRaises(ValueError):
            snapshot(timestamp=datetime(2026, 12, 14))

    def test_rejects_negative_or_nonfinite_power(self):
        for value in (-1, float("nan"), float("inf")):
            with self.subTest(value=value), self.assertRaises(ValueError):
                snapshot(solar_w=value)

    def test_rejects_simultaneous_grid_import_export(self):
        with self.assertRaises(ValueError):
            snapshot(grid_import_w=10, grid_export_w=5)

    def test_rejects_simultaneous_battery_charge_discharge(self):
        with self.assertRaises(ValueError):
            snapshot(battery_charge_w=10, battery_discharge_w=5)

    def test_soc_requires_capacity_pair(self):
        with self.assertRaises(ValueError):
            snapshot(battery_capacity_wh=None)


class MonitoringTests(unittest.TestCase):
    def test_power_balance_and_surplus(self):
        result = power_balance(snapshot())
        self.assertEqual(result.solar_surplus_w, 700)
        self.assertEqual(result.balance_error_w, 700)

    def test_reserve_limited_energy(self):
        self.assertEqual(usable_battery_energy_wh(snapshot()), 5000)
        self.assertEqual(autonomy_hours(snapshot(), 500), 10)

    def test_missing_battery_telemetry_is_zero_available_energy(self):
        self.assertEqual(usable_battery_energy_wh(snapshot(
            battery_soc_pct=None, battery_capacity_wh=None)), 0)


class AdvisorySchedulerTests(unittest.TestCase):
    def test_only_discretionary_loads_that_fit_surplus(self):
        loads = [FlexibleLoad("water-heater", 500, 1),
                 FlexibleLoad("dryer", 900, 1),
                 FlexibleLoad("medical-device", 50, 1, critical=True)]
        result = suggest_load_shifts(snapshot(), loads, 2)
        self.assertEqual([x.load_name for x in result], ["water-heater"])
        self.assertEqual(result[0].energy_wh, 500)

    def test_low_soc_blocks_suggestions(self):
        self.assertEqual(suggest_load_shifts(
            snapshot(battery_soc_pct=15), [FlexibleLoad("pump", 100, 1)], 2), ())

    def test_no_battery_data_does_not_prevent_solar_only_surplus_advice(self):
        result = suggest_load_shifts(snapshot(
            battery_soc_pct=None, battery_capacity_wh=None),
            [FlexibleLoad("dishwasher", 400, 1)], 2)
        self.assertEqual(len(result), 1)

    def test_negative_window_rejected(self):
        with self.assertRaises(ValueError):
            suggest_load_shifts(snapshot(), [], -1)


class HeatReuseTests(unittest.TestCase):
    def test_water_heat_recovery_estimate(self):
        stream = ThermalStream(flow_lpm=2, delta_t_c=20, recovery_efficiency=0.5)
        self.assertAlmostEqual(recoverable_heat_kwh(stream, 1), 1.3953333333)

    def test_efficiency_bounds(self):
        with self.assertRaises(ValueError):
            ThermalStream(1, 10, 1.1)


if __name__ == "__main__":
    unittest.main()
