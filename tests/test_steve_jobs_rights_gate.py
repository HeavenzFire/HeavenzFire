"""Tests for the Steve Jobs fail-closed rights gate.

Author: Zachary Dakota Hulse
"""
import sys
import unittest
from pathlib import Path

AUTHOR = "Zachary Dakota Hulse"
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "research" / "jobs_avatar"))

from rights_gate import (
    Decision, REQUIRED_CLEARANCES, RightsEvidence, evaluate_rights,
)


def complete_evidence(**overrides):
    values = dict(
        written_authorization=True,
        clearances=REQUIRED_CLEARANCES,
        evidence_ids=frozenset({"signed-grant-001"}),
        permitted_uses=frozenset({"internal_demo"}),
        prohibited_uses=frozenset(),
        revocable=True,
        deletion_commitment=True,
        disclosure_required=True,
        identity="steve_jobs",
    )
    values.update(overrides)
    return RightsEvidence(**values)


class TestSteveRightsGate(unittest.TestCase):
    def test_missing_evidence_denies(self):
        self.assertEqual(evaluate_rights(None, "internal_demo"), Decision.DENY)

    def test_silence_or_no_written_authorization_denies(self):
        self.assertEqual(evaluate_rights(complete_evidence(written_authorization=False), "internal_demo"), Decision.DENY)

    def test_incomplete_clearances_abstain(self):
        self.assertEqual(evaluate_rights(complete_evidence(clearances=frozenset()), "internal_demo"), Decision.ABSTAIN)

    def test_empty_provenance_abstains(self):
        self.assertEqual(evaluate_rights(complete_evidence(evidence_ids=frozenset()), "internal_demo"), Decision.ABSTAIN)

    def test_scope_mismatch_denies(self):
        self.assertEqual(evaluate_rights(complete_evidence(), "public_release"), Decision.DENY)

    def test_explicit_prohibition_denies(self):
        evidence = complete_evidence(prohibited_uses=frozenset({"internal_demo"}))
        self.assertEqual(evaluate_rights(evidence, "internal_demo"), Decision.DENY)

    def test_wrong_identity_denies(self):
        self.assertEqual(evaluate_rights(complete_evidence(identity="someone_else"), "internal_demo"), Decision.DENY)

    def test_nonrevocable_grant_abstains(self):
        self.assertEqual(evaluate_rights(complete_evidence(revocable=False), "internal_demo"), Decision.ABSTAIN)

    def test_missing_deletion_or_disclosure_controls_abstains(self):
        self.assertEqual(evaluate_rights(complete_evidence(deletion_commitment=False), "internal_demo"), Decision.ABSTAIN)
        self.assertEqual(evaluate_rights(complete_evidence(disclosure_required=False), "internal_demo"), Decision.ABSTAIN)

    def test_complete_scope_matched_written_evidence_allows(self):
        self.assertEqual(evaluate_rights(complete_evidence(), "internal_demo"), Decision.ALLOW)


if __name__ == "__main__":
    unittest.main()
