import math
import unittest
from phase_radix import accounting, phase_noise_metrics


class PhaseRadixTests(unittest.TestCase):
    def test_target_at_sigma_015(self):
        b = phase_noise_metrics(2, 0.15)
        eight = phase_noise_metrics(8, 0.15)
        self.assertAlmostEqual(b["symbol_error"], 1.1619247664e-25, delta=1e-34)
        self.assertAlmostEqual(b["gross_good_bits_per_symbol"], 1.0, places=8)
        self.assertAlmostEqual(eight["gross_good_bits_per_symbol"], 2.9734654824, places=8)
        self.assertAlmostEqual(eight["symbol_error"], 0.00884483919, places=9)
        self.assertAlmostEqual(eight["bit_error"], 0.00294827973, places=9)
        self.assertAlmostEqual(eight["mutual_information_bits_per_symbol"], 2.91812116266, places=8)
        self.assertAlmostEqual(eight["ideal_symbol_code_rate"], 0.97270705422, places=8)

    def test_radix_16_beats_8_but_32_falls_at_point_015(self):
        values = {m: phase_noise_metrics(m, 0.15)["gross_good_bits_per_symbol"]
                  for m in (8, 16, 32)}
        self.assertGreater(values[16], values[8])
        self.assertGreater(values[16], values[32])

    def test_mutual_information_keeps_rising_when_gross_score_falls(self):
        eight = phase_noise_metrics(8, 0.15)
        sixteen = phase_noise_metrics(16, 0.15)
        thirty_two = phase_noise_metrics(32, 0.15)
        self.assertGreater(sixteen["gross_good_bits_per_symbol"], thirty_two["gross_good_bits_per_symbol"])
        self.assertGreater(thirty_two["mutual_information_bits_per_symbol"],
                           sixteen["mutual_information_bits_per_symbol"])

    def test_efficiency_and_overhead_are_explicit_multipliers(self):
        base = accounting(8, 0.15, 1.0, 0.0)["information_bits_per_launched_photon_ideal_code"]
        adjusted = accounting(8, 0.15, 0.8, 0.25)["information_bits_per_launched_photon_ideal_code"]
        self.assertAlmostEqual(adjusted, base * 0.8 / 1.25, places=12)

    def test_invalid_radix_rejected(self):
        with self.assertRaises(ValueError):
            phase_noise_metrics(3, 0.15)


if __name__ == "__main__":
    unittest.main()
