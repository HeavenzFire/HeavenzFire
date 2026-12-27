import unittest
from wardenclyffe_sim.measurement_integrity import validate_instrument_provenance,validate_clock_sync
class ProvenanceClockTests(unittest.TestCase):
 def record(self): return {"instrument_id":"meter-A","serial_number":"S1","calibration_id":"CAL1","calibration_expires_utc":"2027-01-01T00:00:00Z","units":"W","sample_rate_hz":1,"timestamp_source":"PTP","raw_data_sha256":"a"*64,"calibrated":True}
 def test_valid_provenance_fixture(self): self.assertTrue(validate_instrument_provenance(self.record(),observed_utc="2026-12-27T00:00:00Z")["provenance_valid"])
 def test_expired_calibration_rejected(self): r=self.record();r["calibration_expires_utc"]="2020-01-01T00:00:00Z";self.assertFalse(validate_instrument_provenance(r,observed_utc="2026-12-27T00:00:00Z")["measurement_authorized"])
 def test_bad_raw_hash_rejected(self): r=self.record();r["raw_data_sha256"]="bad";self.assertFalse(validate_instrument_provenance(r,observed_utc="2026-12-27T00:00:00Z")["raw_hash_valid"])
 def test_clock_sync_valid_fixture(self):
  s=[{"utc":"2026-12-27T00:00:00Z","monotonic_ns":1_000_000_000,"offset_ms":2,"uncertainty_ms":1},{"utc":"2026-12-27T00:00:01Z","monotonic_ns":2_000_000_000,"offset_ms":3,"uncertainty_ms":1}];self.assertTrue(validate_clock_sync(s)["clock_valid"])
 def test_nonmonotonic_clock_rejected(self):
  s=[{"utc":"2026-12-27T00:00:00Z","monotonic_ns":2,"offset_ms":0,"uncertainty_ms":1},{"utc":"2026-12-27T00:00:01Z","monotonic_ns":1,"offset_ms":0,"uncertainty_ms":1}];self.assertFalse(validate_clock_sync(s)["clock_valid"])
 def test_excess_uncertainty_rejected(self):
  s=[{"utc":"2026-12-27T00:00:00Z","monotonic_ns":1,"offset_ms":0,"uncertainty_ms":1},{"utc":"2026-12-27T00:00:01Z","monotonic_ns":1_000_000_001,"offset_ms":0,"uncertainty_ms":20}];self.assertFalse(validate_clock_sync(s)["clock_valid"])


    def test_holdover_bound(self):
        from wardenclyffe_sim.measurement_integrity import clock_holdover_seconds
        self.assertEqual(clock_holdover_seconds(current_offset_ms=2,drift_ppm=10,uncertainty_ms=3)["holdover_seconds"],4500)
    def test_holdover_uncertainty_exhausts_margin(self):
        from wardenclyffe_sim.measurement_integrity import clock_holdover_seconds
        with self.assertRaises(ValueError):clock_holdover_seconds(current_offset_ms=49,drift_ppm=10,uncertainty_ms=2)
    def test_holdover_zero_drift_not_finite_claim(self):
        from wardenclyffe_sim.measurement_integrity import clock_holdover_seconds
        self.assertIsNone(clock_holdover_seconds(current_offset_ms=0,drift_ppm=0,uncertainty_ms=1)["holdover_seconds"])
    def test_power_uncertainty_uncorrelated(self):
        from wardenclyffe_sim.measurement_integrity import propagate_power_uncertainty
        x=propagate_power_uncertainty(volts=10,amps=2,voltage_std=.1,current_std=.2);self.assertAlmostEqual(x["power_std_w"],(0.2**2+2**2)**.5);self.assertFalse(x["measured"])
    def test_power_uncertainty_correlation(self):
        from wardenclyffe_sim.measurement_integrity import propagate_power_uncertainty
        x=propagate_power_uncertainty(volts=10,amps=2,voltage_std=.1,current_std=.2,correlation=1);self.assertAlmostEqual(x["power_std_w"],2.2)
    def test_invalid_correlation_rejected(self):
        from wardenclyffe_sim.measurement_integrity import propagate_power_uncertainty
        with self.assertRaises(ValueError):propagate_power_uncertainty(volts=1,amps=1,voltage_std=1,current_std=1,correlation=1.1)
    def test_token_counts_reconcile(self):
        from wardenclyffe_sim.measurement_integrity import reconcile_token_counts
        x=reconcile_token_counts(provider_tokens=10,tokenizer_tokens=10,stream_tokens=10,provider_timestamp_utc="2026-12-27T00:00:00Z",stream_timestamp_utc="2026-12-27T00:00:00.100Z");self.assertTrue(x["reconciled"])
    def test_token_count_mismatch_detected(self):
        from wardenclyffe_sim.measurement_integrity import reconcile_token_counts
        x=reconcile_token_counts(provider_tokens=10,tokenizer_tokens=11,stream_tokens=10,provider_timestamp_utc="2026-12-27T00:00:00Z",stream_timestamp_utc="2026-12-27T00:00:00Z");self.assertFalse(x["counts_match"])
    def test_token_timestamp_skew_detected(self):
        from wardenclyffe_sim.measurement_integrity import reconcile_token_counts
        x=reconcile_token_counts(provider_tokens=10,tokenizer_tokens=10,stream_tokens=10,provider_timestamp_utc="2026-12-27T00:00:00Z",stream_timestamp_utc="2026-12-27T00:00:03Z");self.assertFalse(x["timestamps_aligned"])
    def test_idle_baseline_stable_fixture(self):
        from wardenclyffe_sim.measurement_integrity import assess_idle_baseline
        x=assess_idle_baseline([4.0,4.01,3.99,4.0,4.01,4.0]);self.assertTrue(x["stable"]);self.assertAlmostEqual(x["baseline_w"],4.0)
    def test_idle_baseline_drift_rejected(self):
        from wardenclyffe_sim.measurement_integrity import assess_idle_baseline
        x=assess_idle_baseline([4,4,4,4,5,5,5,5],max_relative_drift=.05);self.assertFalse(x["stable"]);self.assertIsNone(x["baseline_w"])
    def test_idle_baseline_requires_minimum_samples(self):
        from wardenclyffe_sim.measurement_integrity import assess_idle_baseline
        with self.assertRaises(ValueError):assess_idle_baseline([4,4,4])
if __name__=="__main__":unittest.main()


from wardenclyffe_sim.test_measurement_followups import *
