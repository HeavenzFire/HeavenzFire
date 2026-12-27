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
