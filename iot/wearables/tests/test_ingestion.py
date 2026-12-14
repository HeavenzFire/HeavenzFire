import unittest
from iot.wearables.ingestion import ConsentError, ConsentGrant, SampleValidationError, WearableIngestor
from iot.wearables.pbpk_research import PBPKResearchContext, couple_observation

HR_UUID = "00002a37-0000-1000-8000-00805f9b34fb"
NOW = "2026-12-14T16:00:00-06:00"


def make_grant(**overrides):
    data = dict(grant_id="consent-test-001", device_id="local-device-01",
                owner_attested=True, metrics=frozenset({"heart_rate"}),
                purpose="personal_wellness_research", granted_at=NOW, revoked=False)
    data.update(overrides)
    return ConsentGrant(**data)


class IngestionTests(unittest.TestCase):
    def setUp(self):
        self.grant = make_grant()
        self.ingestor = WearableIngestor({self.grant.grant_id: self.grant})

    def ingest(self, **overrides):
        args = dict(device_id="local-device-01", characteristic_uuid=HR_UUID,
                    value=72, observed_at=NOW, grant_id=self.grant.grant_id)
        args.update(overrides)
        return self.ingestor.ingest_gatt_value(**args)

    def test_valid_sample_is_utc_normalized(self):
        sample = self.ingest()
        self.assertEqual((sample.metric, sample.value), ("heart_rate", 72.0))
        self.assertTrue(sample.observed_at.endswith("+00:00"))
        self.assertTrue(sample.research_only)

    def test_missing_grant_denies(self):
        with self.assertRaises(ConsentError):
            self.ingest(grant_id="missing")

    def test_wrong_device_denies(self):
        with self.assertRaises(ConsentError):
            self.ingest(device_id="other-device")

    def test_unattested_owner_denies(self):
        g = make_grant(owner_attested=False)
        with self.assertRaises(ConsentError):
            WearableIngestor({g.grant_id: g}).ingest_gatt_value(
                device_id=g.device_id, characteristic_uuid=HR_UUID,
                value=72, observed_at=NOW, grant_id=g.grant_id)

    def test_revoked_grant_denies(self):
        g = make_grant(revoked=True)
        with self.assertRaises(ConsentError):
            WearableIngestor({g.grant_id: g}).ingest_gatt_value(
                device_id=g.device_id, characteristic_uuid=HR_UUID,
                value=72, observed_at=NOW, grant_id=g.grant_id)

    def test_metric_not_consented_denies(self):
        g = make_grant(metrics=frozenset({"spo2"}))
        with self.assertRaises(ConsentError):
            WearableIngestor({g.grant_id: g}).ingest_gatt_value(
                device_id=g.device_id, characteristic_uuid=HR_UUID,
                value=72, observed_at=NOW, grant_id=g.grant_id)

    def test_unknown_characteristic_denies(self):
        with self.assertRaises(SampleValidationError):
            self.ingest(characteristic_uuid="00000000-0000-0000-0000-000000000000")

    def test_out_of_bounds_denies(self):
        with self.assertRaises(SampleValidationError):
            self.ingest(value=999)

    def test_timezone_required(self):
        with self.assertRaises(SampleValidationError):
            self.ingest(observed_at="2026-12-14T16:00:00")

    def test_pbpk_requires_provenance(self):
        sample = self.ingest()
        context = PBPKResearchContext("demo", "1.0", "set-1", "",
                                      "personal_wellness_research", {"volume": 1.0})
        with self.assertRaises(ValueError):
            couple_observation(sample, context)

    def test_pbpk_has_no_clinical_or_dose_output(self):
        sample = self.ingest()
        context = PBPKResearchContext("demo", "1.0", "set-1", "synthetic fixture",
                                      "personal_wellness_research", {"volume": 1.0})
        result = couple_observation(sample, context)
        self.assertTrue(result.research_only)
        self.assertFalse(result.clinical_use_permitted)
        self.assertIsNone(result.dose_recommendation)


if __name__ == "__main__":
    unittest.main()
