import unittest
from datetime import date

from q21_finance.ledger import (
    JournalEntry, Ledger, LedgerError, NormalSide, Posting,
    pediatric_fund_accounts,
)


def entry(entry_id, debit=12500, credit=12500, fund="GENERAL"):
    return JournalEntry(
        entry_id=entry_id,
        effective_date=date(2026, 12, 14),
        description="Illustrative accounting entry; no funds transferred",
        source_reference="SIMULATED-DOC-001",
        created_by="test",
        postings=(
            Posting("1000", NormalSide.DEBIT, debit, fund),
            Posting("4000", NormalSide.CREDIT, credit, fund),
        ),
    )


class LedgerTests(unittest.TestCase):
    def setUp(self):
        self.ledger = Ledger(pediatric_fund_accounts())

    def test_balanced_entry_posts(self):
        self.ledger.post(entry("J-001"))
        self.assertEqual(len(self.ledger.entries), 1)

    def test_unbalanced_entry_rejected_without_mutation(self):
        with self.assertRaisesRegex(LedgerError, "unbalanced"):
            self.ledger.post(entry("J-002", debit=12500, credit=12499))
        self.assertEqual(self.ledger.entries, ())

    def test_duplicate_id_rejected(self):
        self.ledger.post(entry("J-003"))
        with self.assertRaisesRegex(LedgerError, "unique"):
            self.ledger.post(entry("J-003"))

    def test_zero_and_negative_amounts_rejected(self):
        for amount in (0, -1):
            with self.subTest(amount=amount), self.assertRaises(LedgerError):
                self.ledger.post(entry(f"J-{amount}", debit=amount, credit=amount))

    def test_float_amount_rejected(self):
        bad = JournalEntry(
            "J-FLOAT", date(2026, 12, 14), "bad", (
                Posting("1000", NormalSide.DEBIT, 1.5, "GENERAL"),
                Posting("4000", NormalSide.CREDIT, 1, "GENERAL"),
            ), "SIM-2", "test",
        )
        with self.assertRaisesRegex(LedgerError, "integer"):
            self.ledger.post(bad)

    def test_account_fund_mismatch_rejected(self):
        bad = JournalEntry(
            "J-FUND", date(2026, 12, 14), "bad", (
                Posting("1000", NormalSide.DEBIT, 10, "PEDIATRIC"),
                Posting("4000", NormalSide.CREDIT, 10, "GENERAL"),
            ), "SIM-3", "test",
        )
        with self.assertRaisesRegex(LedgerError, "fund"):
            self.ledger.post(bad)

    def test_restricted_account_requires_program_and_tag(self):
        bad = JournalEntry(
            "J-RESTRICT", date(2026, 12, 14), "restricted", (
                Posting("5000", NormalSide.DEBIT, 100, "PEDIATRIC"),
                Posting("3100", NormalSide.CREDIT, 100, "PEDIATRIC"),
            ), "SIM-4", "test",
        )
        with self.assertRaisesRegex(LedgerError, "program and restriction"):
            self.ledger.post(bad)

    def test_restricted_posting_with_dimensions_validates(self):
        good = JournalEntry(
            "J-RESTRICT-OK", date(2026, 12, 14), "restricted", (
                Posting("5000", NormalSide.DEBIT, 100, "PEDIATRIC",
                        "CHILD-WELLNESS", restriction_tag="DONOR-RESTRICTED"),
                Posting("3100", NormalSide.CREDIT, 100, "PEDIATRIC",
                        "CHILD-WELLNESS", restriction_tag="DONOR-RESTRICTED"),
            ), "SIM-5", "test",
        )
        self.ledger.post(good)
        self.assertEqual(len(self.ledger.entries), 1)


if __name__ == "__main__":
    unittest.main()
