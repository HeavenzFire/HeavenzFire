"""Tests for apples-to-apples allocation policy comparisons."""
import random
import unittest

from abundance_engine.benchmark import compare_policies


class AllocationBenchmarkTests(unittest.TestCase):
    def setUp(self):
        self.recipients = [
            {"name": "small", "demand": 10.0, "weight": 1.0},
            {"name": "large", "demand": 90.0, "weight": 3.0},
            {"name": "clinic", "demand": 20.0, "weight": 2.0},
        ]

    def test_both_policies_use_identical_supply_and_demand(self):
        result = compare_policies(60.0, self.recipients)
        self.assertEqual(result["schema"], "heavenzfire.abundance-engine.benchmark.v1")
        self.assertTrue(result["input_contract"]["same_supply_for_both_policies"])
        self.assertTrue(result["input_contract"]["same_recipient_demands_for_both_policies"])
        self.assertTrue(result["input_contract"]["same_recipient_set_for_all_policies"])
        self.assertEqual(len(result["comparisons"]), 3)
        for policy in result["comparisons"]:
            self.assertAlmostEqual(policy["total_allocated"] + policy["total_unmet"], 120.0)
            self.assertAlmostEqual(policy["total_allocated"] + policy["unused_supply"], 60.0)
            for row in policy["recipients"]:
                self.assertGreaterEqual(row["allocated"], 0.0)
                self.assertLessEqual(row["allocated"], row["demand"])

    def test_proportional_policy_equalizes_positive_demand_service_fraction(self):
        result = compare_policies(60.0, self.recipients)
        proportional = result["comparisons"][1]
        rates = [row["service_fraction"] for row in proportional["recipients"]]
        self.assertAlmostEqual(max(rates) - min(rates), 0.0)
        self.assertAlmostEqual(proportional["coverage_fraction"], 0.5)

    def test_equal_share_equalizes_absolute_allocations_when_no_caps_bind(self):
        result = compare_policies(30.0, [
            {"name": "a", "demand": 100.0},
            {"name": "b", "demand": 100.0},
            {"name": "c", "demand": 100.0},
        ])
        amounts = [row["allocated"] for row in result["comparisons"][2]["recipients"]]
        self.assertEqual(amounts, [10.0, 10.0, 10.0])

    def test_equal_share_redistributes_after_a_demand_cap(self):
        result = compare_policies(50.0, [
            {"name": "small", "demand": 5.0},
            {"name": "medium", "demand": 40.0},
            {"name": "large", "demand": 100.0},
        ])
        allocations = {
            row["name"]: row["allocated"]
            for row in result["comparisons"][2]["recipients"]
        }
        self.assertAlmostEqual(allocations["small"], 5.0)
        self.assertAlmostEqual(allocations["medium"], 22.5)
        self.assertAlmostEqual(allocations["large"], 22.5)

    def test_randomized_three_policy_conservation_and_caps(self):
        rng = random.Random(20261205)
        for _ in range(200):
            recipients = [
                {"name": f"r{i}", "demand": rng.uniform(0, 100), "weight": rng.uniform(0.1, 5)}
                for i in range(rng.randint(1, 12))
            ]
            supply = rng.uniform(0, 500)
            result = compare_policies(supply, recipients)
            total_demand = sum(item["demand"] for item in recipients)
            for policy in result["comparisons"]:
                self.assertAlmostEqual(
                    policy["total_allocated"] + policy["total_unmet"],
                    total_demand, places=7
                )
                self.assertAlmostEqual(
                    policy["total_allocated"] + policy["unused_supply"],
                    min(supply, total_demand), places=7
                )
                for row in policy["recipients"]:
                    self.assertGreaterEqual(row["allocated"], -1e-9)
                    self.assertLessEqual(row["allocated"], row["demand"] + 1e-9)

    def test_weighted_max_min_matches_existing_allocator(self):
        from abundance_engine.allocator import allocate
        expected = allocate(60.0, self.recipients)
        result = compare_policies(60.0, self.recipients)
        actual_rows = result["comparisons"][0]["recipients"]
        self.assertEqual(
            {row["name"]: row["allocated"] for row in actual_rows},
            {row["name"]: row["allocated"] for row in expected["recipients"]},
        )

    def test_zero_and_surplus_supply_boundaries(self):
        zero = compare_policies(0.0, self.recipients)
        for policy in zero["comparisons"]:
            self.assertAlmostEqual(policy["total_allocated"], 0.0)
            self.assertAlmostEqual(policy["unused_supply"], 0.0)
        surplus = compare_policies(200.0, self.recipients)
        for policy in surplus["comparisons"]:
            self.assertAlmostEqual(policy["total_allocated"], 120.0)
            self.assertAlmostEqual(policy["total_unmet"], 0.0)
            self.assertAlmostEqual(policy["unused_supply"], 80.0)

    def test_zero_demand_is_explicit_and_excluded_from_service_range(self):
        result = compare_policies(5.0, [
            {"name": "idle", "demand": 0.0},
            {"name": "active", "demand": 10.0},
        ])
        for policy in result["comparisons"]:
            self.assertEqual(policy["recipients"][0]["service_fraction"], 1.0)
            self.assertAlmostEqual(policy["minimum_service_fraction"], 0.5)
            self.assertAlmostEqual(policy["maximum_service_fraction"], 0.5)

    def test_invalid_inputs_fail_closed(self):
        for supply in (-1.0, float("nan"), True):
            with self.subTest(supply=supply), self.assertRaises((TypeError, ValueError)):
                compare_policies(supply, self.recipients)
        with self.assertRaises(ValueError):
            compare_policies(5.0, [])
        with self.assertRaises(ValueError):
            compare_policies(5.0, [{"name": "x", "demand": 1}, {"name": "x", "demand": 2}])


if __name__ == "__main__":
    unittest.main()
