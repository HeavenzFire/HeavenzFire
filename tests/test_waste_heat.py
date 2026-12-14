import unittest
from datetime import datetime, timedelta, timezone

from heavenzfire.energy.waste_heat import (
    MeterSample,
    ThermodynamicInputError,
    carnot_efficiency,
    heat_exergy_kw,
    heat_pump_balance,
    heat_pump_carnot_cop,
    heat_rate_kw,
    interval_energy_kwh,
    measured_cop,
    net_electric_kw,
)


class WasteHeatTests(unittest.TestCase):
    def test_carnot_efficiency_uses_kelvin(self):
        self.assertAlmostEqual(carnot_efficiency(50, 25), 1 - 298.15 / 323.15)

    def test_exergy_is_below_heat_for_low_grade_source(self):
        exergy = heat_exergy_kw(100, 50, 25)
        self.assertGreater(exergy, 0)
        self.assertLess(exergy, 8)

    def test_heat_rate_units(self):
        self.assertAlmostEqual(heat_rate_kw(0.5, 4.18, 10), 20.9)

    def test_heat_pump_carnot_cop(self):
        self.assertAlmostEqual(heat_pump_carnot_cop(30, 60), 333.15 / 30)

    def test_heat_pump_energy_balance(self):
        self.assertEqual(heat_pump_balance(80, 20), 100)

    def test_net_generation_subtracts_parasitics_and_can_be_negative(self):
        self.assertEqual(net_electric_kw(2, 3), -1)
        self.assertEqual(net_electric_kw(5, 2), 3)

    def test_measured_cop_rejects_second_law_violation(self):
        with self.assertRaises(ThermodynamicInputError):
            measured_cop(100, 1, 30, 60)

    def test_meter_interval(self):
        t0 = datetime(2026, 12, 14, 12, tzinfo=timezone.utc)
        a = MeterSample(t0, 100)
        b = MeterSample(t0 + timedelta(hours=1), 104.5)
        self.assertEqual(interval_energy_kwh(a, b), 4.5)

    def test_meter_rejects_reset_and_reordered_time(self):
        t0 = datetime(2026, 12, 14, 12, tzinfo=timezone.utc)
        a = MeterSample(t0, 100)
        with self.assertRaises(ThermodynamicInputError):
            interval_energy_kwh(a, MeterSample(t0 + timedelta(hours=1), 99))
        with self.assertRaises(ThermodynamicInputError):
            interval_energy_kwh(a, MeterSample(t0, 101))

    def test_meter_requires_timezone(self):
        with self.assertRaises(ThermodynamicInputError):
            MeterSample(datetime(2026, 12, 14, 12), 10)


if __name__ == "__main__":
    unittest.main()
