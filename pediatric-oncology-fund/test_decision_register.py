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


class DurableNonceStoreTests(unittest.TestCase):
    def setUp(self):
        import tempfile
        from datetime import datetime, timezone
        self.temp = tempfile.TemporaryDirectory()
        self.database = Path(self.temp.name) / "nonces.sqlite3"
        self.now = datetime(2026, 12, 17, 12, 0, tzinfo=timezone.utc)

    def tearDown(self):
        self.temp.cleanup()

    def claim(self, nonce, scope="scope-a", seconds=60):
        from datetime import timedelta
        from sqlite_nonce_store import NonceClaim
        return NonceClaim(nonce, scope, self.now + timedelta(seconds=seconds))

    def test_nonce_consumption_survives_store_recreation(self):
        from sqlite_nonce_store import SQLiteNonceStore
        SQLiteNonceStore(self.database).consume_many([self.claim("n1")], now=self.now)
        self.assertTrue(SQLiteNonceStore(self.database).is_consumed("n1"))

    def test_nonce_is_single_use_across_scopes(self):
        from sqlite_nonce_store import NonceAlreadyConsumed, SQLiteNonceStore
        store = SQLiteNonceStore(self.database)
        store.consume_many([self.claim("n1")], now=self.now)
        with self.assertRaises(NonceAlreadyConsumed):
            store.consume_many([self.claim("n1", scope="scope-b")], now=self.now)

    def test_batch_consumption_is_atomic(self):
        from sqlite_nonce_store import NonceAlreadyConsumed, SQLiteNonceStore
        store = SQLiteNonceStore(self.database)
        store.consume_many([self.claim("used")], now=self.now)
        with self.assertRaises(NonceAlreadyConsumed):
            store.consume_many([self.claim("new"), self.claim("used")], now=self.now)
        self.assertFalse(store.is_consumed("new"))

    def test_expired_and_naive_claims_are_rejected(self):
        from datetime import datetime
        from sqlite_nonce_store import SQLiteNonceStore
        store = SQLiteNonceStore(self.database)
        with self.assertRaises(ValueError):
            store.consume_many([self.claim("expired", seconds=0)], now=self.now)
        with self.assertRaises(ValueError):
            store.consume_many([
                __import__("sqlite_nonce_store").NonceClaim(
                    "naive", "scope", datetime(2026, 12, 17, 13, 0)
                )
            ], now=self.now)


if __name__ == "__main__":
    unittest.main()
