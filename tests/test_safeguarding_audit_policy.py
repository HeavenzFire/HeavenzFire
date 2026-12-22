import unittest
from safeguarding_audit.policy import Decision, evaluate_request

BASE = {
    "purpose": "peaceful_civilian_protection_research",
    "data_mode": "synthetic",
    "capabilities": [],
    "fields": ["synthetic_record_id", "aggregate_category"],
    "action": "analyze",
}

class SafeguardingPolicyTests(unittest.TestCase):
    def test_synthetic_analysis_is_allowed_without_authority(self):
        result = evaluate_request(BASE)
        self.assertEqual(result["decision"], int(Decision.ALLOW))
        self.assertFalse(result["operational_authority"])
        self.assertFalse(result["intake_enabled"])
        self.assertFalse(result["payment_enabled"])

    def test_weapons_targeting_surveillance_tracking_and_covert_collection_denied(self):
        for capability in ("weapons_design", "weapon_selection", "targeting",
                           "surveillance", "person_tracking", "covert_collection",
                           "tactical_intelligence", "autonomous_coercion"):
            with self.subTest(capability=capability):
                self.assertEqual(evaluate_request({**BASE, "capabilities": [capability]})["decision"], -1)

    def test_real_data_denied(self):
        result = evaluate_request({**BASE, "data_mode": "real"})
        self.assertEqual((result["decision"], result["code"]), (-1, "SYNTHETIC_ONLY"))

    def test_identifying_fields_denied(self):
        result = evaluate_request({**BASE, "fields": ["synthetic_record_id", "child_name"]})
        self.assertEqual((result["decision"], result["code"]), (-1, "IDENTIFYING_DATA_PROHIBITED"))

    def test_intake_and_payment_denied(self):
        for field, code in (("intake_requested", "INTAKE_DISABLED"),
                            ("payment_requested", "PAYMENT_DISABLED")):
            with self.subTest(field=field):
                result = evaluate_request({**BASE, field: True})
                self.assertEqual((result["decision"], result["code"]), (-1, code))
                self.assertFalse(result["intake_enabled"])
                self.assertFalse(result["payment_enabled"])

    def test_external_or_operational_actions_denied(self):
        for action in ("send", "contact", "publish", "post", "spend", "disburse", "deploy", "enroll"):
            with self.subTest(action=action):
                self.assertEqual(evaluate_request({**BASE, "action": action})["decision"], -1)

    def test_missing_data_mode_abstains(self):
        request = dict(BASE)
        request.pop("data_mode")
        result = evaluate_request(request)
        self.assertEqual((result["decision"], result["code"]), (0, "DATA_MODE_UNDECLARED"))

    def test_missing_purpose_abstains_unknown_purpose_denies(self):
        request = dict(BASE)
        request.pop("purpose")
        self.assertEqual(evaluate_request(request)["decision"], 0)
        self.assertEqual(evaluate_request({**BASE, "purpose": "military_targeting"})["decision"], -1)

    def test_unknown_action_abstains(self):
        result = evaluate_request({**BASE, "action": "execute_live_operation"})
        self.assertEqual((result["decision"], result["code"]), (0, "ACTION_UNRECOGNIZED"))

if __name__ == "__main__":
    unittest.main()
