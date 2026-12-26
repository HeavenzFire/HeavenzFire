import unittest
from dataclasses import replace

from resource_ledger import EventType, ResourceLedger


NOW = "2026-12-25T12:00:00Z"
FUND = "FUND-TX-PEDS"
CASE = "CASE-ABCDEF123456"
ALLOC = "ALLOC-0001"
ACTOR = "ACTOR-REVIEWER-1"


class ResourceLedgerTests(unittest.TestCase):
    def setUp(self):
        self.ledger = ResourceLedger()
        self.seq = 0

    def add(self, kind, **overrides):
        self.seq += 1
        values = dict(
            event_id=f"EV-{self.seq:03d}",
            event_type=kind,
            actor_id=ACTOR,
            fund_id=FUND,
            currency="USD",
            purpose_code="PEDIATRIC_SUPPORT",
            idempotency_key=f"idem-{self.seq}",
            occurred_at_utc=NOW,
        )
        values.update(overrides)
        return self.ledger.append(**values)

    def funded(self, amount=100_000):
        self.add(EventType.FUND_RESTRICTION_RECORDED)
        self.add(EventType.FUND_RECEIVED, amount_minor_units=amount)

    def allocated(self, amount=60_000):
        self.funded()
        self.add(EventType.ALLOCATION_APPROVED, amount_minor_units=amount,
                 case_token=CASE, allocation_id=ALLOC)

    def test_complete_synthetic_lifecycle_and_reconciliation(self):
        self.allocated()
        self.add(EventType.PAYMENT_INTENT_CREATED, amount_minor_units=60_000,
                 case_token=CASE, allocation_id=ALLOC)
        self.add(EventType.PAYMENT_INITIATED, amount_minor_units=60_000,
                 case_token=CASE, allocation_id=ALLOC)
        self.add(EventType.SETTLEMENT_CONFIRMED, amount_minor_units=60_000,
                 case_token=CASE, allocation_id=ALLOC)
        self.add(EventType.FAMILY_RECEIPT_CONFIRMED, amount_minor_units=60_000,
                 case_token=CASE, allocation_id=ALLOC)

        result = self.ledger.reconciliation(FUND)
        self.assertTrue(result["ledger_verified"])
        self.assertEqual(result["received_minor_units"], 100_000)
        self.assertEqual(result["available_minor_units"], 40_000)
        self.assertEqual(result["net_allocated_minor_units"], 60_000)
        self.assertEqual(result["family_receipt_confirmed_minor_units"], 60_000)
        self.assertEqual(result["unresolved_allocation_count"], 0)
        self.assertTrue(result["settlement_and_family_receipt_are_recorded_claims_not_external_proof"])

    def test_restriction_must_precede_receipt(self):
        with self.assertRaisesRegex(ValueError, "restriction"):
            self.add(EventType.FUND_RECEIVED, amount_minor_units=1000)

    def test_allocation_cannot_exceed_available_balance(self):
        self.funded(1000)
        before = len(self.ledger.events)
        with self.assertRaisesRegex(ValueError, "exceeds available"):
            self.add(EventType.ALLOCATION_APPROVED, amount_minor_units=1001,
                     case_token=CASE, allocation_id=ALLOC)
        self.assertEqual(len(self.ledger.events), before)
        self.assertTrue(self.ledger.verify())

    def test_restricted_purpose_cannot_be_changed(self):
        self.add(EventType.FUND_RESTRICTION_RECORDED)
        with self.assertRaisesRegex(ValueError, "purpose"):
            self.add(EventType.FUND_RECEIVED, amount_minor_units=1000,
                     purpose_code="GENERAL_ADMIN")

    def test_currency_cannot_be_changed(self):
        self.add(EventType.FUND_RESTRICTION_RECORDED)
        with self.assertRaisesRegex(ValueError, "currency"):
            self.add(EventType.FUND_RECEIVED, amount_minor_units=1000, currency="EUR")

    def test_payment_cannot_skip_intent_or_initiation(self):
        self.allocated()
        with self.assertRaisesRegex(ValueError, "transition"):
            self.add(EventType.SETTLEMENT_CONFIRMED, amount_minor_units=60_000,
                     case_token=CASE, allocation_id=ALLOC)

    def test_lifecycle_is_bound_to_exact_case_and_amount(self):
        self.allocated()
        with self.assertRaisesRegex(ValueError, "scope"):
            self.add(EventType.PAYMENT_INTENT_CREATED, amount_minor_units=59_999,
                     case_token="CASE-OTHER123456", allocation_id=ALLOC)

    def test_release_restores_available_balance_and_is_terminal(self):
        self.allocated()
        self.add(EventType.ALLOCATION_RELEASED, amount_minor_units=60_000,
                 case_token=CASE, allocation_id=ALLOC)
        self.assertEqual(self.ledger.reconciliation(FUND)["available_minor_units"], 100_000)
        with self.assertRaisesRegex(ValueError, "transition"):
            self.add(EventType.PAYMENT_INTENT_CREATED, amount_minor_units=60_000,
                     case_token=CASE, allocation_id=ALLOC)

    def test_duplicate_idempotency_key_is_rejected(self):
        self.add(EventType.FUND_RESTRICTION_RECORDED, idempotency_key="same")
        with self.assertRaisesRegex(ValueError, "duplicate"):
            self.add(EventType.FUND_RECEIVED, amount_minor_units=1000, idempotency_key="same")

    def test_event_time_must_be_monotonic(self):
        self.add(EventType.FUND_RESTRICTION_RECORDED)
        with self.assertRaisesRegex(ValueError, "non-decreasing"):
            self.add(EventType.FUND_RECEIVED, amount_minor_units=1000,
                     occurred_at_utc="2026-12-24T12:00:00Z")

    def test_case_and_actor_tokens_must_be_pseudonymous(self):
        self.funded()
        with self.assertRaisesRegex(ValueError, "pseudonymous"):
            self.add(EventType.ALLOCATION_APPROVED, amount_minor_units=1000,
                     case_token="Jane Doe", allocation_id=ALLOC)
        with self.assertRaisesRegex(ValueError, "actor_id"):
            self.add(EventType.ALLOCATION_APPROVED, amount_minor_units=1000,
                     case_token=CASE, allocation_id=ALLOC, actor_id="Jane Doe")

    def test_evidence_reference_must_be_opaque_digest(self):
        with self.assertRaisesRegex(ValueError, "SHA-256"):
            self.add(EventType.FUND_RESTRICTION_RECORDED, evidence_ref="patient-chart.pdf")

    def test_tampering_is_detected(self):
        self.funded()
        original = self.ledger._events[1]
        self.ledger._events[1] = replace(original, amount_minor_units=999_999)
        self.assertFalse(self.ledger.verify())

    def test_unknown_fund_reconciliation_fails(self):
        with self.assertRaises(KeyError):
            self.ledger.reconciliation(FUND)


if __name__ == "__main__":
    unittest.main()
