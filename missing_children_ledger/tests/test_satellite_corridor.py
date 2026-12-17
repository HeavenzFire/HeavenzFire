import unittest
from datetime import datetime, timezone

from missing_children_ledger.satellite_corridor import (
    ALLOWED_LICENSE_STATUS,
    GateError,
    aggregate_corridor_buckets,
    authorize_operational_use_or_external_sharing,
    evidence_limitations,
    satellite_metadata_record,
)

NOW = datetime(2026, 12, 17, 12, 0, tzinfo=timezone.utc)
CAPTURE = "2026-12-17T10:00:00Z"


class SatelliteCorridorSafetyTests(unittest.TestCase):
    def satellite_metadata(self, **overrides):
        record = {
            "source": "public-catalog-example",
            "license_status": ALLOWED_LICENSE_STATUS,
            "capture_time": CAPTURE,
            "coarse_footprint": "coarse-grid-cell-17",
            "resolution_m": 10.0,
            "metadata_only": True,
        }
        record.update(overrides)
        return record

    def corridor_row(self, **overrides):
        row = {
            "source_kind": "ADS-B",
            "corridor_id": "coarse-corridor-east",
            "bucket_start": CAPTURE,
            "bucket_seconds": 3600,
            "observation_count": 7,
            "corridor_area_km2": 25.0,
        }
        row.update(overrides)
        return row

    def test_satellite_metadata_only_and_provenance_hash(self):
        result = satellite_metadata_record(self.satellite_metadata(), now=NOW)
        self.assertEqual(result["hash_scope"], "canonical_metadata_only_not_imagery_content")
        self.assertEqual(len(result["provenance_sha256"]), 64)
        self.assertTrue(result["metadata_only"])

    def test_satellite_license_gate_fails_closed(self):
        with self.assertRaises(GateError):
            satellite_metadata_record(
                self.satellite_metadata(license_status="unknown_or_restricted"), now=NOW
            )

    def test_satellite_pixels_or_private_imagery_are_rejected(self):
        with self.assertRaises(GateError):
            satellite_metadata_record(self.satellite_metadata(metadata_only=False), now=NOW)
        with self.assertRaises(GateError):
            satellite_metadata_record(self.satellite_metadata(image_bytes="pixels"), now=NOW)

    def test_purpose_limitation_rejects_tracking_or_targeting(self):
        with self.assertRaises(GateError):
            satellite_metadata_record(self.satellite_metadata(), purpose="track_person", now=NOW)
        with self.assertRaises(GateError):
            aggregate_corridor_buckets([self.corridor_row()], purpose="target", now=NOW)

    def test_identifier_and_individual_track_fields_are_rejected(self):
        for field in ("tail_number", "mmsi", "callsign", "track_id", "latitude", "position"):
            with self.subTest(field=field), self.assertRaises(GateError):
                aggregate_corridor_buckets([self.corridor_row(**{field: "private-id"})], now=NOW)

    def test_only_preaggregated_corridor_bucket_records_are_accepted(self):
        with self.assertRaises(GateError):
            aggregate_corridor_buckets(
                [self.corridor_row(observation_count=1, aircraft_positions=[{"x": 1}])],
                now=NOW,
            )

    def test_small_cells_are_suppressed_without_exact_count_or_density(self):
        result = aggregate_corridor_buckets(
            [self.corridor_row(observation_count=4)], now=NOW
        )[0]
        self.assertTrue(result["suppressed"])
        self.assertIsNone(result["observation_count"])
        self.assertIsNone(result["density_per_km2"])

    def test_large_cells_emit_only_aggregate_count_and_density(self):
        result = aggregate_corridor_buckets(
            [self.corridor_row(observation_count=10)], now=NOW
        )[0]
        self.assertFalse(result["suppressed"])
        self.assertEqual(result["observation_count"], 10)
        self.assertEqual(result["density_per_km2"], 0.4)
        self.assertNotIn("tail_number", result)
        self.assertNotIn("track", result)

    def test_retention_limit_and_timezone_are_enforced(self):
        old = self.corridor_row(bucket_start="2026-10-01T00:00:00Z")
        with self.assertRaises(GateError):
            aggregate_corridor_buckets([old], now=NOW)
        with self.assertRaises(GateError):
            aggregate_corridor_buckets([self.corridor_row(bucket_start="2026-12-17T10:00:00")], now=NOW)

    def test_human_review_and_licensed_counsel_gate_fail_closed(self):
        with self.assertRaises(GateError):
            authorize_operational_use_or_external_sharing(
                human_review_approved=True, licensed_counsel_approved=False
            )
        with self.assertRaises(GateError):
            authorize_operational_use_or_external_sharing(
                human_review_approved=False, licensed_counsel_approved=True
            )
        authorize_operational_use_or_external_sharing(
            human_review_approved=True, licensed_counsel_approved=True
        )

    def test_limitations_are_explicit(self):
        limits = " ".join(evidence_limitations()).lower()
        self.assertIn("cannot identify a child", limits)
        self.assertIn("gaps", limits)
        self.assertIn("correlation is not causation", limits)
        self.assertIn("never prove", limits)


if __name__ == "__main__":
    unittest.main()
