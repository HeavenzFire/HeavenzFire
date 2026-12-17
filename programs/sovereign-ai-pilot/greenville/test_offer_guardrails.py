import json
import unittest
from pathlib import Path


class SovereignAIOfferGuardrailTests(unittest.TestCase):
    def setUp(self):
        self.path = Path(__file__).with_name("offer-draft.json")
        self.offer = json.loads(self.path.read_text(encoding="utf-8"))

    def test_price_remains_unconfirmed_and_unapproved(self):
        self.assertIsNone(self.offer["price_minor_units"])
        self.assertFalse(self.offer["price_approved"])
        self.assertIsNone(self.offer["approval_reference"])\n        self.assertIn("unconfirmed", self.offer["price_note"].lower())\n        self.assertIn("not a price", self.offer["price_note"].lower())

    def test_no_checkout_payment_contact_or_publication(self):
        self.assertEqual(self.offer["status"], "DRAFT_NOT_SENT")
        for key in (
            "checkout_enabled",
            "payment_execution_enabled",
            "contact_enabled",
            "public_communications_enabled",
        ):
            self.assertFalse(self.offer[key])

    def test_offer_has_observable_acceptance_and_safety_boundaries(self):
        self.assertTrue(self.offer["deliverables"])
        self.assertTrue(self.offer["exclusions"])
        self.assertTrue(self.offer["acceptance"])
        joined = " ".join(self.offer["exclusions"]).lower()
        self.assertIn("credential", joined)
        self.assertIn("telemetry", joined)
        self.assertIn("third-party", joined)


if __name__ == "__main__":
    unittest.main()
