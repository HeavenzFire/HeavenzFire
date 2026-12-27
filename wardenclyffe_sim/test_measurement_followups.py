import unittest
from wardenclyffe_sim.measurement_followups import sign_provenance_bundle,verify_provenance_bundle
class ProvenanceSignatureChainTests(unittest.TestCase):
 def setUp(self): self.key=b"synthetic-test-key-material-32b"; self.bundle={"instrument":"fixture-1","raw_sha256":"a"*64,"acquired_utc":"2026-12-27T00:00:00Z","calibration":"fixture-cal"}
 def test_valid_signature(self):
  sig=sign_provenance_bundle(self.bundle,key=self.key);self.assertTrue(verify_provenance_bundle(self.bundle,sig,key=self.key)["valid"])
 def test_payload_tamper_detected(self):
  sig=sign_provenance_bundle(self.bundle,key=self.key);changed=dict(self.bundle,raw_sha256="b"*64);self.assertFalse(verify_provenance_bundle(changed,sig,key=self.key)["valid"])
 def test_wrong_key_detected(self):
  sig=sign_provenance_bundle(self.bundle,key=self.key);self.assertFalse(verify_provenance_bundle(self.bundle,sig,key=b"another-test-key-material-32b")["valid"])
 def test_short_key_rejected(self):
  with self.assertRaises(ValueError):sign_provenance_bundle(self.bundle,key=b"short")

from wardenclyffe_sim.measurement_followups import validate_utc_rollover
class UtcRolloverTests(unittest.TestCase):
 def test_leap_second_rollover(self):
  s=[{"utc":"2016-12-31T23:59:59Z","monotonic_ns":1000000000},{"utc":"2016-12-31T23:59:60Z","monotonic_ns":2000000000},{"utc":"2017-01-01T00:00:00Z","monotonic_ns":3000000000}]
  self.assertTrue(validate_utc_rollover(s)["valid"]);self.assertEqual(validate_utc_rollover(s)["leap_seconds"],1)
 def test_timezone_offsets_normalize(self):
  s=[{"utc":"2026-12-27T00:00:00+00:00","monotonic_ns":0},{"utc":"2026-12-26T19:00:01-05:00","monotonic_ns":1000000000}]
  self.assertTrue(validate_utc_rollover(s)["valid"])
 def test_monotonic_discontinuity_rejected(self):
  s=[{"utc":"2026-12-27T00:00:00Z","monotonic_ns":2000000000},{"utc":"2026-12-27T00:00:01Z","monotonic_ns":1000000000}]
  self.assertFalse(validate_utc_rollover(s)["valid"])
 def test_unknown_leap_second_rejected(self):
  s=[{"utc":"2026-12-31T23:59:60Z","monotonic_ns":0},{"utc":"2027-01-01T00:00:00Z","monotonic_ns":1000000000}]
  self.assertFalse(validate_utc_rollover(s)["valid"])

from wardenclyffe_sim.measurement_followups import monte_carlo_power_uncertainty
class CalibrationMonteCarloTests(unittest.TestCase):
 def test_mc_tracks_first_order_uncertainty(self):
  x=monte_carlo_power_uncertainty(volts=12,amps=2,voltage_std=.1,current_std=.02,draws=30000,seed=31)
  self.assertLess(x["relative_std_difference"],.12);self.assertFalse(x["measured"])
 def test_seed_reproducible(self):
  a=monte_carlo_power_uncertainty(volts=5,amps=1,voltage_std=.1,current_std=.03,draws=2000,seed=4)
  b=monte_carlo_power_uncertainty(volts=5,amps=1,voltage_std=.1,current_std=.03,draws=2000,seed=4)
  self.assertEqual(a,b)
 def test_invalid_covariance_rejected(self):
  with self.assertRaises(ValueError):monte_carlo_power_uncertainty(volts=1,amps=1,voltage_std=1,current_std=1,correlation=1.1)
 def test_draw_floor(self):
  with self.assertRaises(ValueError):monte_carlo_power_uncertainty(volts=1,amps=1,voltage_std=.1,current_std=.1,draws=10)

from wardenclyffe_sim.measurement_followups import select_idle_windows
class IdleWindowSelectionTests(unittest.TestCase):
 def test_stable_constant_series_selects_window(self):
  x=select_idle_windows([4.0]*64,window_sizes=(8,16,32))
  self.assertEqual(x["selected_window_size"],8);self.assertTrue(x["windows"][0]["stable"])
 def test_step_change_rejected_as_unstable(self):
  x=select_idle_windows([4.0]*32+[5.0]*32,window_sizes=(8,16,32))
  self.assertIsNone(x["selected_window_size"])
 def test_too_short_series_has_no_candidate(self):
  self.assertIsNone(select_idle_windows([4,4,4,4],window_sizes=(8,16))["selected_window_size"])
 def test_negative_samples_rejected(self):
  with self.assertRaises(ValueError):select_idle_windows([1,-1,1,1])

from wardenclyffe_sim.measurement_followups import convert_electrical_units
class ElectricalUnitDimensionalGuardTests(unittest.TestCase):
 def test_voltage_millivolt_conversion(self): self.assertAlmostEqual(convert_electrical_units(1200,source_unit="mV",target_unit="V"),1.2)
 def test_current_milliamp_conversion(self): self.assertAlmostEqual(convert_electrical_units(500,source_unit="mA",target_unit="A"),.5)
 def test_power_milliwatt_conversion(self): self.assertAlmostEqual(convert_electrical_units(2500,source_unit="mW",target_unit="W"),2.5)
 def test_cross_dimension_rejected(self):
  with self.assertRaises(ValueError):convert_electrical_units(1,source_unit="V",target_unit="A")
 def test_unknown_unit_rejected(self):
  with self.assertRaises(ValueError):convert_electrical_units(1,source_unit="dBm",target_unit="W")


import base64,hashlib
from datetime import datetime,timezone
from wardenclyffe_sim.measurement_followups import validate_meter_acquisition,replay_meter_records
class MeterAcquisitionAdapterTests(unittest.TestCase):
 def setUp(self):
  raw=b"fixture-only-meter-payload"
  self.record={"schema_version":1,"instrument_id":"fixture-meter-01","calibration_id":"fixture-cal-01","calibration_valid_until_utc":"2027-01-01T00:00:00Z","raw_payload_b64":base64.b64encode(raw).decode(),"raw_payload_sha256":hashlib.sha256(raw).hexdigest(),"acquired_utc":"2026-12-27T09:00:00Z","monotonic_ns":1000000000,"voltage":12000,"voltage_unit":"mV","current":500,"current_unit":"mA"}
  self.now=datetime(2026,12,27,tzinfo=timezone.utc)
 def test_valid_envelope_normalizes_units(self):
  x=validate_meter_acquisition(self.record,now_utc=self.now);self.assertTrue(x["valid"]);self.assertAlmostEqual(x["power_w"],6.0);self.assertFalse(x["measured"])
 def test_raw_digest_mismatch_rejected(self):
  x=dict(self.record,raw_payload_sha256="0"*64);self.assertEqual(validate_meter_acquisition(x,now_utc=self.now)["reason"],"raw_payload_digest_mismatch")
 def test_expired_calibration_rejected(self):
  x=dict(self.record,calibration_valid_until_utc="2026-12-26T00:00:00Z");self.assertEqual(validate_meter_acquisition(x,now_utc=self.now)["reason"],"calibration_expired")
 def test_missing_provenance_rejected(self):
  x=dict(self.record);del x["instrument_id"];self.assertFalse(validate_meter_acquisition(x,now_utc=self.now)["valid"])
 def test_replay_rejects_duplicate_sequence(self):
  x=replay_meter_records([self.record,self.record],now_utc=self.now);self.assertEqual((x["accepted"],x["rejected"]),(1,1))
 def test_timezone_required(self):
  x=dict(self.record,acquired_utc="2026-12-27T09:00:00");self.assertFalse(validate_meter_acquisition(x,now_utc=self.now)["valid"])

from wardenclyffe_sim.measurement_followups import verify_meter_replay_fixture
class MeterRawReplayIntegrityTests(unittest.TestCase):
 def test_exact_payload_roundtrip(self):
  raw=b"sample-fixture";x=verify_meter_replay_fixture(base64.b64encode(raw).decode(),hashlib.sha256(raw).hexdigest(),expected_length=len(raw));self.assertTrue(x["valid"])
 def test_changed_payload_detected(self):
  raw=b"sample-fixture";x=verify_meter_replay_fixture(base64.b64encode(raw+b"x").decode(),hashlib.sha256(raw).hexdigest());self.assertFalse(x["valid"])
 def test_length_mismatch_detected(self):
  raw=b"abc";x=verify_meter_replay_fixture(base64.b64encode(raw).decode(),hashlib.sha256(raw).hexdigest(),expected_length=4);self.assertFalse(x["valid"])
 def test_malformed_base64_rejected(self):
  self.assertFalse(verify_meter_replay_fixture("%%%","0"*64)["valid"])

from wardenclyffe_sim.measurement_followups import validate_calibration_certificate
class MeterCalibrationTraceabilityTests(unittest.TestCase):
 def setUp(self):
  self.cert={"certificate_id":"CERT-FIXTURE-1","issuer":"Fixture Lab","instrument_id":"fixture-meter-01","valid_from_utc":"2026-01-01T00:00:00Z","valid_until_utc":"2027-01-01T00:00:00Z","certificate_sha256":"a"*64}
 def test_acquisition_inside_validity_window(self):self.assertTrue(validate_calibration_certificate(self.cert,acquired_utc="2026-12-27T00:00:00Z")["valid"])
 def test_expired_certificate_rejected(self):self.assertFalse(validate_calibration_certificate(self.cert,acquired_utc="2027-01-02T00:00:00Z")["valid"])
 def test_instrument_identity_retained(self):self.assertEqual(validate_calibration_certificate(self.cert,acquired_utc="2026-06-01T00:00:00Z")["instrument_id"],"fixture-meter-01")
 def test_missing_certificate_digest_rejected(self):
  x=dict(self.cert);del x["certificate_sha256"];self.assertFalse(validate_calibration_certificate(x,acquired_utc="2026-06-01T00:00:00Z")["valid"])

from wardenclyffe_sim.measurement_followups import validate_meter_clock_quality
class MeterClockQualityTests(unittest.TestCase):
 def setUp(self):self.sample={"clock_offset_ms":12.5,"clock_uncertainty_ms":4.0,"acquired_utc":"2026-12-27T09:00:00Z","monotonic_ns":1000}
 def test_within_clock_bounds_accepted(self):self.assertTrue(validate_meter_clock_quality(self.sample)["valid"])
 def test_excess_offset_rejected(self):self.assertFalse(validate_meter_clock_quality(dict(self.sample,clock_offset_ms=101))["valid"])
 def test_excess_uncertainty_rejected(self):self.assertFalse(validate_meter_clock_quality(dict(self.sample,clock_uncertainty_ms=26))["valid"])
 def test_naive_timestamp_rejected(self):self.assertFalse(validate_meter_clock_quality(dict(self.sample,acquired_utc="2026-12-27T09:00:00"))["valid"])

from wardenclyffe_sim.measurement_followups import normalize_meter_schema
class MeterSchemaCompatibilityTests(unittest.TestCase):
 def test_v1_passthrough(self):
  x={"schema_version":1,"voltage":None};r=normalize_meter_schema(x);self.assertTrue(r["supported"]);self.assertEqual(r["record"],x)
 def test_v2_timestamp_migration(self):
  r=normalize_meter_schema({"schema_version":2,"sample_time_utc":"2026-12-27T00:00:00Z","monotonic_clock_ns":5});self.assertEqual(r["record"]["acquired_utc"],"2026-12-27T00:00:00Z");self.assertEqual(r["record"]["monotonic_ns"],5)
 def test_unknown_version_rejected(self):self.assertFalse(normalize_meter_schema({"schema_version":3})["supported"])
 def test_missing_readings_remain_missing(self):
  r=normalize_meter_schema({"schema_version":2,"sample_time_utc":"2026-12-27T00:00:00Z"});self.assertNotIn("voltage",r["record"]);self.assertNotIn("current",r["record"])
