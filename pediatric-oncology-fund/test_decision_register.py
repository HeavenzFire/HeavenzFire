import json
import unittest
from pathlib import Path


class OwnerDecisionRegisterTests(unittest.TestCase):
    def test_all_foundation_and_scope_decisions_remain_pending(self):
        path = Path(__file__).with_name("decision-register.json")
        register = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(register["decision_authority"], "Zach / governing authority")
        self.assertGreaterEqual(len(register["decisions"]), 1)
        for decision in register["decisions"]:
            self.assertEqual(decision["owner"], "Zach")
            self.assertEqual(decision["status"], "PENDING_OWNER_DECISION")
            self.assertIsNone(decision["selected_value"])
            self.assertFalse(decision["default_applied"])

    def test_execution_and_external_actions_remain_disabled(self):
        path = Path(__file__).with_name("decision-register.json")
        register = json.loads(path.read_text(encoding="utf-8"))
        for key in (
            "service_enabled",
            "payment_execution_enabled",
            "external_contact_enabled",
            "public_communications_enabled",
        ):
            self.assertFalse(register[key])


if __name__ == "__main__":
    unittest.main()
