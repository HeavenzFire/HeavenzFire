import math
import unittest

from calculator import (
    break_even_efficiency_hs_per_w,
    daily_electricity_cost_usd,
    daily_net_usd,
    marginal_efficiency_hs_per_w,
    system_efficiency_hs_per_w,
)


class MiningEconomicsTests(unittest.TestCase):
    def test_system_and_marginal_efficiency_use_different_denominators(self):
        self.assertAlmostEqual(system_efficiency_hs_per_w(1000, 100), 10.0)
        self.assertAlmostEqual(marginal_efficiency_hs_per_w(1000, 100, 60), 25.0)

    def test_daily_energy_cost(self):
        self.assertAlmostEqual(daily_electricity_cost_usd(40, 0.15), 0.144)

    def test_daily_net_applies_pool_fee_once(self):
        self.assertAlmostEqual(daily_net_usd(1.00, 0.01, 40, 0.15, 0.10), 0.746)

    def test_break_even_threshold_no_other_costs(self):
        # r = $0.0001 per H/s per day, tariff = $0.10/kWh, fee = 1%.
        expected = 0.024 * 0.10 / (0.0001 * 0.99)
        self.assertAlmostEqual(
            break_even_efficiency_hs_per_w(0.10, 0.0001, 0.01, 1000),
            expected,
        )

    def test_break_even_accounts_for_other_costs(self):
        threshold = break_even_efficiency_hs_per_w(0.10, 0.0001, 0.01, 1000, 0.01)
        self.assertGreater(threshold, break_even_efficiency_hs_per_w(0.10, 0.0001, 0.01, 1000))

    def test_invalid_power_and_uncovered_costs_fail_closed(self):
        with self.assertRaises(ValueError):
            marginal_efficiency_hs_per_w(100, 50, 50)
        with self.assertRaises(ValueError):
            break_even_efficiency_hs_per_w(0.10, 0.000001, 0.01, 1000, 1.00)
        with self.assertRaises(ValueError):
            daily_net_usd(1, 1.0, 40, 0.15)


if __name__ == "__main__":
    unittest.main()
