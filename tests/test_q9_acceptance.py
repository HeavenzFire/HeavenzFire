"""Deterministic Q9 contract tests; no external service is contacted."""
import os, unittest
from unittest.mock import patch
from tools.q9_acceptance import Check, collect, is_loopback_url, probe

class Q9PolicyTests(unittest.TestCase):
 def test_non_loopback_rejected_before_request(self):
  with patch("urllib.request.build_opener", side_effect=AssertionError("network path invoked")):
   result = probe("https://203.0.113.7/health")
  self.assertEqual(result.status, "BLOCKED")
  self.assertIn("no request sent", result.detail)

 def test_literal_loopback_ipv4_and_ipv6(self):
  self.assertTrue(is_loopback_url("http://127.0.0.1:8765/health"))
  self.assertTrue(is_loopback_url("http://[::1]:8765/health"))

 def test_hostname_and_non_http_scheme_rejected(self):
  self.assertFalse(is_loopback_url("http://localhost:8765/health"))
  self.assertFalse(is_loopback_url("file:///etc/passwd"))
  self.assertFalse(is_loopback_url("ftp://127.0.0.1/file"))

 def test_local_unavailable_is_blocker(self):
  with patch("urllib.request.build_opener", side_effect=OSError("connection refused")):
   self.assertEqual(probe("http://127.0.0.1:8765/health").status, "BLOCKED")

 def test_health_does_not_establish_quota_free_claim(self):
  with patch.dict(os.environ, {}, clear=True), patch("tools.q9_acceptance.probe", side_effect=lambda u: Check(u,"PASS","mock")):
   report = collect()
  self.assertEqual(report["quota_free_claim"], "NOT_ESTABLISHED")
  self.assertEqual(report["overall"], "BLOCKED")
  self.assertTrue(any("offline_test_evidence" in b for b in report["blockers"]))

 def test_missing_owner_and_egress_evidence_fail_closed(self):
  with patch.dict(os.environ, {}, clear=True), patch("tools.q9_acceptance.probe", side_effect=lambda u: Check(u,"PASS","mock")):
   report = collect()
  self.assertTrue(any("device_owner_confirmation" in b for b in report["blockers"]))
  self.assertTrue(any("firewall_egress_policy" in b for b in report["blockers"]))

if __name__ == "__main__": unittest.main()