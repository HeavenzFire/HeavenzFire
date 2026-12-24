"""Deterministic randomized invariants and independent allocator cross-checks."""
import random
import unittest

from abundance_engine.allocator import allocate


def reference_allocate(supply, recipients):
    """Independent bisection reference for x_i = min(d_i, w_i * level)."""
    total_demand = sum(item["demand"] for item in recipients)
    if supply >= total_demand:
        return {item["name"]: item["demand"] for item in recipients}
    if total_demand == 0:
        return {item["name"]: 0.0 for item in recipients}
    lower = 0.0
    upper = max(item["demand"] / item["weight"] for item in recipients)
    for _ in range(120):
        level = (lower + upper) / 2.0
        allocated = sum(
            min(item["demand"], item["weight"] * level) for item in recipients
        )
        if allocated > supply:
            upper = level
        else:
            lower = level
    return {
        item["name"]: min(item["demand"], item["weight"] * lower)
        for item in recipients
    }


class RandomizedAllocatorProperties(unittest.TestCase):
    def test_randomized_cases_match_independent_bisection_reference(self):
        rng = random.Random(20261205)
        for case in range(300):
            count = rng.randint(1, 8)
            recipients = [
                {
                    "name": f"recipient-{index}",
                    "demand": rng.uniform(0.0, 100.0),
                    "weight": rng.uniform(0.05, 5.0),
                }
                for index in range(count)
            ]
            total_demand = sum(item["demand"] for item in recipients)
            supply = rng.uniform(0.0, max(1.0, total_demand * 1.5))
            actual = allocate(supply, recipients)
            actual_by_name = {
                row["name"]: row["allocated"] for row in actual["recipients"]
            }
            expected = reference_allocate(supply, recipients)
            for name, value in expected.items():
                with self.subTest(case=case, recipient=name):
                    self.assertAlmostEqual(actual_by_name[name], value, places=8)

    def test_randomized_cases_preserve_caps_and_conservation(self):
        rng = random.Random(314159)
        for case in range(300):
            recipients = [
                {
                    "name": f"r-{index}",
                    "demand": rng.uniform(0.0, 250.0),
                    "weight": rng.uniform(0.01, 10.0),
                }
                for index in range(rng.randint(1, 10))
            ]
            total_demand = sum(item["demand"] for item in recipients)
            supply = rng.uniform(0.0, max(1.0, total_demand * 1.75))
            result = allocate(supply, recipients)
            self.assertLessEqual(result["total_allocated"], supply + 1e-8)
            self.assertAlmostEqual(
                result["total_allocated"] + result["total_unmet"],
                result["total_demand"],
                places=7,
            )
            self.assertAlmostEqual(
                result["total_allocated"] + result["unused_supply"],
                supply,
                places=7,
            )
            for row in result["recipients"]:
                self.assertGreaterEqual(row["allocated"], -1e-10)
                self.assertLessEqual(row["allocated"], row["demand"] + 1e-10)

    def test_randomized_allocations_are_monotone_in_supply(self):
        rng = random.Random(271828)
        for case in range(200):
            recipients = [
                {
                    "name": f"r-{index}",
                    "demand": rng.uniform(0.0, 100.0),
                    "weight": rng.uniform(0.1, 4.0),
                }
                for index in range(rng.randint(1, 8))
            ]
            low_supply = rng.uniform(0.0, 100.0)
            high_supply = low_supply + rng.uniform(0.0, 100.0)
            low = allocate(low_supply, recipients)
            high = allocate(high_supply, recipients)
            low_by_name = {row["name"]: row["allocated"] for row in low["recipients"]}
            for row in high["recipients"]:
                with self.subTest(case=case, recipient=row["name"]):
                    self.assertGreaterEqual(
                        row["allocated"] + 1e-8, low_by_name[row["name"]]
                    )


if __name__ == "__main__":
    unittest.main()
