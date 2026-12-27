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
