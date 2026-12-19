import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REGISTER = ROOT / "workstreams.json"

class WorkstreamReadinessTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(REGISTER.read_text(encoding="utf-8"))
        self.lanes = {lane["id"]: lane for lane in self.data["workstreams"]}

    def test_exactly_five_umbrella_lanes_are_registered(self):
        self.assertEqual(set(self.lanes), {
            "missing_children", "pediatric_support", "digital_independence",
            "sophia_integration", "oasis_ecosystem",
        })

    def test_no_lane_is_marked_as_activated_or_protecting_beneficiaries(self):
        for lane in self.lanes.values():
            self.assertFalse(lane["service_activation_enabled"])
            self.assertEqual(lane["verified_beneficiaries"], 0)

    def test_ci_evidence_is_not_treated_as_service_activation(self):
        for lane in self.lanes.values():
            self.assertGreater(lane["tests_passed"], 0)
            self.assertEqual(lane["tests_failed"], 0)
            self.assertFalse(lane["service_activation_enabled"])

    def test_every_lane_has_explicit_unfinished_blockers(self):
        for lane in self.lanes.values():
            self.assertTrue(lane["blockers"])
            self.assertTrue(all(isinstance(item, str) and item for item in lane["blockers"]))

    def test_draft_workstreams_remain_unmerged(self):
        for lane_id in ("pediatric_support", "digital_independence", "sophia_integration"):
            self.assertEqual(self.lanes[lane_id]["pull_request_state"], "open_draft")

if __name__ == "__main__":
    unittest.main()
