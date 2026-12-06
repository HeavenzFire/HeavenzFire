"""Tests for the synthetic-only Species Continuity tabletop engine."""
from __future__ import annotations

import copy
import json
import math
from pathlib import Path
import unittest

from tools.species_continuity_tabletop import (
    DOMAINS,
    SCENARIO_SCHEMA,
    run_scenario,
    validate_scenario,
)

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "programs" / "species-continuity-v0.1" / "examples" / "synthetic-tabletop-scenario.json"


class SpeciesContinuityTabletopTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.example = json.loads(FIXTURE.read_text(encoding="utf-8"))

    def test_synthetic_eight_domain_fixture_is_valid(self):
        self.assertEqual(validate_scenario(self.example), [])
        self.assertEqual(set(self.example["domains"]), DOMAINS)

    def test_replay_is_deterministic(self):
        self.assertEqual(run_scenario(self.example), run_scenario(copy.deepcopy(self.example)))

    def test_report_is_explicitly_synthetic_and_has_no_score(self):
        report = run_scenario(self.example)
        self.assertIs(report["synthetic"], True)
        self.assertEqual(len(report["domain_summaries"]), 8)
        self.assertEqual(len(report["timeline"]), 12 * 8)
        self.assertNotIn("score", report)
        self.assertNotIn("survival_probability", report)

    def test_report_preserves_model_limitations(self):
        report = run_scenario(self.example)
        self.assertGreaterEqual(len(report["limitations"]), 4)
        self.assertIn("not comparable across domains", report["interpretation"])

    def test_non_synthetic_scenario_is_rejected(self):
        scenario = copy.deepcopy(self.example)
        scenario["synthetic"] = False
        self.assertTrue(any("synthetic=true" in error for error in validate_scenario(scenario)))

    def test_unknown_top_level_field_is_rejected(self):
        scenario = copy.deepcopy(self.example)
        scenario["population_score"] = 0.8
        self.assertTrue(any("unknown fields" in error for error in validate_scenario(scenario)))

    def test_missing_domain_is_rejected(self):
        scenario = copy.deepcopy(self.example)
        del scenario["domains"]["safe-water"]
        self.assertTrue(any("exactly the eight" in error for error in validate_scenario(scenario)))

    def test_unknown_domain_is_rejected(self):
        scenario = copy.deepcopy(self.example)
        scenario["domains"]["population-control"] = scenario["domains"].pop("safe-water")
        self.assertTrue(any("exactly the eight" in error for error in validate_scenario(scenario)))

    def test_boolean_is_not_accepted_as_numeric_level(self):
        scenario = copy.deepcopy(self.example)
        scenario["domains"]["safe-water"]["initial_level"] = True
        self.assertTrue(any("initial_level" in error for error in validate_scenario(scenario)))

    def test_non_finite_level_is_rejected(self):
        scenario = copy.deepcopy(self.example)
        scenario["domains"]["safe-water"]["baseline_level"] = math.inf
        self.assertTrue(any("baseline_level" in error for error in validate_scenario(scenario)))

    def test_oversized_integer_is_rejected_without_crashing(self):
        scenario = copy.deepcopy(self.example)
        scenario["domains"]["safe-water"]["initial_level"] = 10 ** 10000
        self.assertTrue(any("initial_level" in error for error in validate_scenario(scenario)))

    def test_shock_outside_scenario_is_rejected(self):
        scenario = copy.deepcopy(self.example)
        scenario["domains"]["safe-water"]["shocks"][0]["step"] = scenario["steps"]
        self.assertTrue(any("within the scenario" in error for error in validate_scenario(scenario)))

    def test_unknown_shock_field_is_rejected(self):
        scenario = copy.deepcopy(self.example)
        scenario["domains"]["safe-water"]["shocks"][0]["target"] = "community"
        self.assertTrue(any("only step and delta" in error for error in validate_scenario(scenario)))

    def test_run_refuses_invalid_scenario(self):
        scenario = copy.deepcopy(self.example)
        scenario["synthetic"] = "yes"
        with self.assertRaises(ValueError):
            run_scenario(scenario)

    def test_levels_remain_bounded(self):
        report = run_scenario(self.example)
        for row in report["timeline"]:
            self.assertGreaterEqual(row["illustrative_level"], 0)
            self.assertLessEqual(row["illustrative_level"], 100)


if __name__ == "__main__":
    unittest.main()
