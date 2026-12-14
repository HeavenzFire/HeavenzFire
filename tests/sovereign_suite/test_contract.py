"""Static guardrails for the W5-3 architecture contract.

These tests validate that the specification retains its required protocol,
privacy, and recovery commitments. They do not validate a running product.
"""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2] / "docs" / "sovereign-suite"


class SovereignSuiteContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.readme = (ROOT / "README.md").read_text(encoding="utf-8")
        cls.arch = (ROOT / "ARCHITECTURE.md").read_text(encoding="utf-8")
        cls.security = (ROOT / "SECURITY.md").read_text(encoding="utf-8")
        cls.acceptance = (ROOT / "ACCEPTANCE.md").read_text(encoding="utf-8")

    def test_required_protocols_are_named(self):
        for protocol in ("IMAP", "SMTP", "JMAP", "CalDAV", "iCalendar", "CRDT"):
            with self.subTest(protocol=protocol):
                self.assertIn(protocol, self.arch)

    def test_privacy_non_goals_are_explicit(self):
        for term in ("telemetry", "advertising", "tracking pixels", "phone-home"):
            with self.subTest(term=term):
                self.assertIn(term, self.security.lower() + self.readme.lower())

    def test_offline_and_export_are_first_class(self):
        self.assertIn("Offline", self.readme)
        self.assertIn("Import, export, backup", self.arch)
        self.assertIn("Portability", self.acceptance)

    def test_key_and_conflict_safety_are_test_gated(self):
        for test_id in ("KEY-01", "KEY-02", "DRIVE-02", "BACK-01"):
            with self.subTest(test_id=test_id):
                self.assertIn(test_id, self.acceptance)

    def test_spec_does_not_claim_implementation(self):
        self.assertIn("implementation is not yet claimed", self.readme)
        self.assertIn("No runtime implementation or passing test suite is claimed", self.acceptance)


if __name__ == "__main__":
    unittest.main()
