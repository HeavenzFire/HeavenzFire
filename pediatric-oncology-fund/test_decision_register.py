import json
import unittest
from pathlib import Path


class OwnerDecisionRegisterTests(unittest.TestCase):
    def load_register(self):
        path = Path(__file__).with_name("decision-register.json")
        return json.loads(path.read_text(encoding="utf-8"))

    def test_nonprofit_life_first_direction_is_decided_but_limited(self):
        register = self.load_register()
        self.assertEqual(
            register["mission_direction"]["selected_value"],
            "nonprofit or life first",
        )
        self.assertEqual(register["mission_direction"]["status"], "DECIDED")
        self.assertEqual(register["mission_direction"]["decided_by"], "Zach")
        self.assertEqual(register["mission_direction"]["decision_date"], "2026-12-17")
        self.assertIn("not a legal-entity selection", register["mission_direction"]["scope"])

    def test_legal_entity_and_geography_remain_pending(self):
        register = self.load_register()
        decisions = {item["id"]: item for item in register["decisions"]}
        for decision_id in (
            "legal_entity_and_foundation_route",
            "geographic_scope",
            "eligibility_policy",
            "award_limits_and_funding",
            "governance_and_approval",
            "service_model_and_launch_boundary",
        ):
            self.assertEqual(decisions[decision_id]["status"], "PENDING_OWNER_DECISION")
            self.assertIsNone(decisions[decision_id]["selected_value"])
            self.assertFalse(decisions[decision_id]["default_applied"])
        legal = register["legal_status"]
        self.assertFalse(legal["entity_formed"])
        self.assertFalse(legal["entity_type_confirmed"])
        self.assertFalse(legal["federal_tax_exempt_status_confirmed"])
        self.assertFalse(legal["texas_tax_exempt_status_confirmed"])
        self.assertFalse(legal["fiscal_sponsor_confirmed"])

    def test_execution_and_external_actions_remain_disabled(self):
        register = self.load_register()
        for key in (
            "service_enabled",
            "payment_execution_enabled",
            "external_contact_enabled",
            "public_communications_enabled",
        ):
            self.assertFalse(register[key])


if __name__ == "__main__":
    unittest.main()
