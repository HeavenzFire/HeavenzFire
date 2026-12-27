"""Contract tests for the Species Continuity v0.1 validator (synthetic fixtures only)."""
from __future__ import annotations

import copy
import json
import math
from pathlib import Path
import unittest

from tools.species_continuity import DOMAINS, EVIDENCE, SCHEMA, validate_assessment

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "programs" / "species-continuity-v0.1" / "examples" / "synthetic-assessment.json"
SCHEMA_FILE = ROOT / "programs" / "species-continuity-v0.1" / "assessment.schema.json"


class SpeciesContinuityContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.example = json.loads(FIXTURE.read_text(encoding="utf-8"))
        cls.schema = json.loads(SCHEMA_FILE.read_text(encoding="utf-8"))

    def test_json_schema_matches_validator_contract(self):
        self.assertEqual(self.schema['properties']['schema']['const'], SCHEMA)
        observation = self.schema['properties']['domain_observations']['items']['properties']
        self.assertEqual(set(observation['domain']['enum']), DOMAINS)
        self.assertEqual(set(observation['evidence_status']['enum']), EVIDENCE)
        scope_properties = self.schema['properties']['scope']['properties']
        self.assertNotIn('latitude', scope_properties)
        self.assertNotIn('longitude', scope_properties)
        self.assertFalse(self.schema['additionalProperties'])
        self.assertFalse(self.schema['properties']['scope']['additionalProperties'])

    def test_synthetic_example_is_contract_valid(self):
        self.assertEqual(validate_assessment(self.example), [])

    def test_unknown_schema_fails_closed(self):
        record = copy.deepcopy(self.example)
        record["schema"] = "heavenzfire.species-continuity.assessment.v9"
        self.assertIn("unsupported schema", validate_assessment(record))

    def test_unknown_top_level_field_fails_closed(self):
        record = copy.deepcopy(self.example)
        record["global_survival_score"] = 0.99
        self.assertTrue(any("unknown fields" in error for error in validate_assessment(record)))

    def test_exact_coordinates_are_not_accepted_in_scope(self):
        record = copy.deepcopy(self.example)
        record["scope"]["latitude"] = 32.0
        record["scope"]["longitude"] = -95.0
        self.assertTrue(any("scope must contain only" in error for error in validate_assessment(record)))

    def test_person_level_fields_are_not_accepted(self):
        record = copy.deepcopy(self.example)
        record["subject_name"] = "Synthetic Person"
        self.assertTrue(any("unknown fields" in error for error in validate_assessment(record)))

    def test_missing_measurement_is_not_converted_to_zero(self):
        record = copy.deepcopy(self.example)
        record["domain_observations"][0]["value"] = None
        record["domain_observations"][0]["evidence_status"] = "unknown"
        self.assertEqual(validate_assessment(record), [])

    def test_null_measurement_requires_unknown_evidence(self):
        record = copy.deepcopy(self.example)
        record["domain_observations"][0]["value"] = None
        self.assertTrue(any("null value requires" in error for error in validate_assessment(record)))

    def test_non_finite_measurement_is_rejected(self):
        record = copy.deepcopy(self.example)
        record["domain_observations"][0]["value"] = math.inf
        self.assertTrue(any("finite number" in error for error in validate_assessment(record)))

    def test_reversed_assessment_window_is_rejected(self):
        record = copy.deepcopy(self.example)
        record["assessment_window"]["start_date"] = "2026-12-01"
        record["assessment_window"]["end_date"] = "2026-11-01"
        self.assertTrue(any("must not follow" in error for error in validate_assessment(record)))

    def test_pending_permission_cannot_be_published(self):
        record = copy.deepcopy(self.example)
        record["data_classification"] = "permissioned-community"
        record["permission_status"] = "pending"
        record["publication_status"] = "approved"
        record["review_status"] = "reviewed"
        self.assertTrue(any("pending or withdrawn" in error for error in validate_assessment(record)))

    def test_synthetic_data_cannot_be_approved_as_real_assessment(self):
        record = copy.deepcopy(self.example)
        record["publication_status"] = "approved"
        record["review_status"] = "reviewed"
        self.assertTrue(any("synthetic records must remain draft" in error for error in validate_assessment(record)))

    def test_unhashable_enum_values_fail_closed_without_crashing(self):
        record = copy.deepcopy(self.example)
        record["scope"]["geographic_level"] = []
        record["data_classification"] = {}
        record["domain_observations"][0]["domain"] = []
        record["domain_observations"][0]["evidence_status"] = []
        record["review_status"] = []
        errors = validate_assessment(record)
        self.assertTrue(any("geographic_level" in error for error in errors))
        self.assertTrue(any("data_classification" in error for error in errors))
        self.assertTrue(any(".domain" in error for error in errors))
        self.assertTrue(any(".evidence_status" in error for error in errors))
        self.assertTrue(any("review_status" in error for error in errors))

    def test_naive_timestamps_are_rejected(self):
        record = copy.deepcopy(self.example)
        record["created_at"] = "2026-12-05T00:00:00"
        self.assertTrue(any("created_at must be" in error for error in validate_assessment(record)))


if __name__ == "__main__":
    unittest.main()
