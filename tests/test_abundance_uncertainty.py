import unittest

from abundance_engine.uncertainty import analyze_uncertainty


class UncertaintyAnalysisTests(unittest.TestCase):
    def setUp(self):
        self.scenario = {
            "supply": 100.0,
            "recipients": [
                {"name": "community-a", "demand": 60.0, "weight": 1.0},
                {"name": "community-b", "demand": 40.0, "weight": 1.0},
                {"name": "clinic", "demand": 30.0, "weight": 1.5},
            ],
            "uncertainty": {
                "supply_relative": 0.10,
                "demand_relative": 0.05,
                "weight_relative": 0.10,
            },
        }

    def test_seeded_runs_are_reproducible(self):
        first = analyze_uncertainty(self.scenario, samples=250, seed=42)
        second = analyze_uncertainty(self.scenario, samples=250, seed=42)
        self.assertEqual(first, second)

    def test_zero_uncertainty_matches_nominal_allocation(self):
        scenario = {
            "supply": 10.0,
            "recipients": [
                {"name": "a", "demand": 8.0},
                {"name": "b", "demand": 8.0},
            ],
        }
        result = analyze_uncertainty(scenario, samples=20, seed=7)
        self.assertAlmostEqual(result["system"]["mean_allocated"], 10.0)
        self.assertAlmostEqual(result["system"]["mean_unmet"], 6.0)
        for row in result["recipients"]:
            self.assertAlmostEqual(row["allocation_stddev"], 0.0)

    def test_allocations_respect_demand_and_conservation(self):
        result = analyze_uncertainty(self.scenario, samples=300, seed=9)
        for row in result["recipients"]:
            self.assertGreaterEqual(row["allocation_p05"], 0.0)
            self.assertLessEqual(row["allocation_p95"], row["nominal_demand"] * 1.05 + 1e-9)
            self.assertGreaterEqual(row["probability_fully_served_in_model"], 0.0)
            self.assertLessEqual(row["probability_fully_served_in_model"], 1.0)
        self.assertGreaterEqual(result["system"]["mean_allocated"], 0.0)
        self.assertGreaterEqual(result["system"]["mean_unmet"], 0.0)
        self.assertLessEqual(result["system"]["mean_coverage_fraction"], 1.0)

    def test_recipient_input_order_does_not_change_named_results(self):
        first = analyze_uncertainty(self.scenario, samples=200, seed=123)
        reversed_scenario = dict(self.scenario)
        reversed_scenario["recipients"] = list(reversed(self.scenario["recipients"]))
        second = analyze_uncertainty(reversed_scenario, samples=200, seed=123)
        first_rows = {row["name"]: row for row in first["recipients"]}
        second_rows = {row["name"]: row for row in second["recipients"]}
        self.assertEqual(first_rows, second_rows)
        self.assertEqual(first["system"], second["system"])

    def test_invalid_sampling_and_uncertainty_inputs_fail_closed(self):
        for samples in (0, 100001, True, 1.5):
            with self.subTest(samples=samples), self.assertRaises((TypeError, ValueError)):
                analyze_uncertainty(self.scenario, samples=samples)
        for relative in (-0.1, 1.0, float("nan"), True):
            scenario = dict(self.scenario)
            scenario["uncertainty"] = {"supply_relative": relative}
            with self.subTest(relative=relative), self.assertRaises((TypeError, ValueError)):
                analyze_uncertainty(scenario, samples=10)
        with self.assertRaises(TypeError):
            analyze_uncertainty(self.scenario, samples=10, seed=True)

    def test_sample_count_and_seed_are_reported(self):
        result = analyze_uncertainty(self.scenario, samples=17, seed=2026)
        self.assertEqual(result["samples"], 17)
        self.assertEqual(result["seed"], 2026)
        self.assertEqual(result["schema"], "heavenzfire.abundance-engine.uncertainty.v1")


if __name__ == "__main__":
    unittest.main()
