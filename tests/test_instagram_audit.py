import copy
import json
import unittest
from pathlib import Path

from heavenzfire_instagram_audit import (
    AuditInputError, approval_blockers, calculate_net_growth_rate, calculate_rate,
    canonical_event_hash, score_audit, validate_event, validate_evidence_manifest,
)
from heavenzfire_instagram_audit.metrics import SCORE_WEIGHTS


def valid_event():
    return {
        "event_type": "instagram.audit.completed",
        "schema_version": "1.0.0",
        "event_id": "event-001",
        "occurred_at": "2026-12-14T20:00:00Z",
        "worker": {"id": "W3-10", "scale": "cell", "parent": "W3"},
        "subject": {"platform": "instagram", "account_ref": "owner-ref", "identity": "sophia"},
        "audit": {"period_start": "2026-12-01", "period_end": "2026-12-14",
                  "score": 85, "maximum_score": 100, "classification": "production-ready",
                  "critical_findings": [], "recommendations": []},
        "evidence": {"manifest_ref": "manifest-001", "source_count": 2,
                     "verified_count": 1, "unverified_count": 1},
        "approval": {"gpt_review": "pending", "muse_verification": "pending",
                     "zach_approval": "pending"},
        "integrity": {"previous_event_hash": None, "event_hash": None},
    }


def valid_manifest():
    return {
        "manifest_id": "manifest-001", "worker_id": "W3-10",
        "created_at": "2026-12-14T20:00:00Z",
        "items": [{
            "evidence_id": "evidence-001", "source_type": "owner_export",
            "collected_at": "2026-12-14T19:00:00Z", "sha256": "a" * 64,
            "verification_status": "verified",
        }],
    }


class MetricsTests(unittest.TestCase):
    def test_rate_math(self):
        self.assertEqual(calculate_rate(12, 200), 6.0)

    def test_rate_rejects_zero_denominator(self):
        with self.assertRaisesRegex(AuditInputError, "denominator"):
            calculate_rate(1, 0)

    def test_rate_rejects_negative_and_boolean_counts(self):
        for value in (-1, True, 1.5):
            with self.subTest(value=value), self.assertRaises(AuditInputError):
                calculate_rate(value, 10)

    def test_net_growth_rate(self):
        self.assertEqual(calculate_net_growth_rate(30, 10, 1000), 2.0)

    def test_net_growth_rejects_zero_baseline(self):
        with self.assertRaises(AuditInputError):
            calculate_net_growth_rate(1, 0, 0)


class ScoringAndSafetyTests(unittest.TestCase):
    def test_score_weights_sum_to_100(self):
        self.assertEqual(sum(SCORE_WEIGHTS.values()), 100)

    def test_perfect_score(self):
        result = score_audit(dict(SCORE_WEIGHTS))
        self.assertEqual(result["score"], 100)
        self.assertEqual(result["maximum_score"], 100)

    def test_score_rejects_missing_category(self):
        with self.assertRaisesRegex(AuditInputError, "mismatch"):
            score_audit({})

    def test_score_rejects_out_of_range_value(self):
        scores = {key: 0 for key in SCORE_WEIGHTS}
        scores["safety_privacy"] = 16
        with self.assertRaises(AuditInputError):
            score_audit(scores)

    def test_critical_blockers_override_numeric_score(self):
        self.assertEqual(approval_blockers(["credential_exposure", "normal_reach_variance"]),
                         ["credential_exposure"])

    def test_evidence_manifest_validates(self):
        validate_evidence_manifest(valid_manifest())

    def test_evidence_manifest_rejects_duplicate_ids(self):
        manifest = valid_manifest()
        manifest["items"].append(copy.deepcopy(manifest["items"][0]))
        with self.assertRaisesRegex(AuditInputError, "unique"):
            validate_evidence_manifest(manifest)

    def test_evidence_manifest_rejects_secret_fields(self):
        manifest = valid_manifest()
        manifest["items"][0]["access_token"] = "must-not-be-stored"
        with self.assertRaisesRegex(AuditInputError, "prohibited"):
            validate_evidence_manifest(manifest)


class EventTests(unittest.TestCase):
    def test_valid_event(self):
        validate_event(valid_event())

    def test_event_rejects_evidence_count_overflow(self):
        event = valid_event()
        event["evidence"]["verified_count"] = 3
        with self.assertRaisesRegex(AuditInputError, "exceed"):
            validate_event(event)

    def test_event_rejects_invalid_scale(self):
        event = valid_event()
        event["worker"]["scale"] = "planetary"
        with self.assertRaisesRegex(AuditInputError, "scale"):
            validate_event(event)

    def test_event_rejects_invalid_approval(self):
        event = valid_event()
        event["approval"]["zach_approval"] = "auto-approved"
        with self.assertRaisesRegex(AuditInputError, "approval"):
            validate_event(event)

    def test_event_rejects_missing_period(self):
        event = valid_event()
        del event["audit"]["period_start"]
        with self.assertRaisesRegex(AuditInputError, "audit missing"):
            validate_event(event)

    def test_event_rejects_secret_fields(self):
        event = valid_event()
        event["subject"]["session_cookie"] = "forbidden"
        with self.assertRaisesRegex(AuditInputError, "prohibited"):
            validate_event(event)

    def test_event_hash_detects_tampering(self):
        event = valid_event()
        event["integrity"]["event_hash"] = canonical_event_hash(event)
        validate_event(event)
        event["audit"]["score"] = 84
        with self.assertRaisesRegex(AuditInputError, "does not match"):
            validate_event(event)

    def test_canonical_hash_ignores_existing_hash_field(self):
        event = valid_event()
        first = canonical_event_hash(event)
        event["integrity"]["event_hash"] = "f" * 64
        self.assertEqual(first, canonical_event_hash(event))

    def test_canonical_hash_changes_when_payload_changes(self):
        event = valid_event()
        first = canonical_event_hash(event)
        event["audit"]["score"] = 86
        self.assertNotEqual(first, canonical_event_hash(event))


class SchemaTests(unittest.TestCase):
    def test_schema_is_parseable_and_declares_required_event_contract(self):
        path = Path(__file__).parents[1] / "docs/workers/W3-10-instagram-audit/schemas/instagram-audit-event.schema.json"
        schema = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(schema["type"], "object")
        self.assertIn("event_type", schema["required"])
        self.assertIn("integrity", schema["required"])
        self.assertEqual(schema["properties"]["worker"]["properties"]["id"]["const"], "W3-10")
        self.assertEqual(
            schema["properties"]["worker"]["properties"]["scale"]["enum"],
            ["quantum", "nano", "micro", "cell", "macro"],
        )


if __name__ == "__main__":
    unittest.main()
