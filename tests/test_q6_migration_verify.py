import importlib.util
import unittest
import sys
from argparse import Namespace
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "q6_harness", "scripts/q6_migration_verify.py")
q6 = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = q6
spec.loader.exec_module(q6)


class Q6HarnessTests(unittest.TestCase):
    def test_rejects_non_loopback_urls(self):
        self.assertFalse(q6.local_url("https://example.com/health"))
        self.assertFalse(q6.local_url("http://192.168.1.4:8080/health"))

    def test_accepts_loopback_urls(self):
        self.assertTrue(q6.local_url("http://127.0.0.1:18797/health"))
        self.assertTrue(q6.local_url("http://localhost:11434/api/tags"))

    @patch.object(q6, "probe")
    def test_offline_report_requires_all_local_checks(self, mocked_probe):
        mocked_probe.side_effect = lambda name, url, timeout: q6.Check(name, True, "mock")
        args = Namespace(
            offline=True,
            orchestrator="http://127.0.0.1:18797/health",
            peerlink="http://127.0.0.1:18990/health",
            inference="http://127.0.0.1:11434/api/tags",
            timeout=1.0, workers=0, vendor_auth_configured=False)
        report = q6.run(args)
        self.assertEqual(report["acceptance"], "PASS")
        self.assertEqual(report["failed"], 0)
        self.assertEqual(report["scope"], "loopback-only")

    @patch.object(q6, "probe")
    def test_vendor_auth_attestation_fails_when_enabled(self, mocked_probe):
        mocked_probe.side_effect = lambda name, url, timeout: q6.Check(name, True, "mock")
        args = Namespace(
            offline=True,
            orchestrator="http://127.0.0.1:18797/health",
            peerlink="http://127.0.0.1:18990/health",
            inference="http://127.0.0.1:11434/api/tags",
            timeout=1.0, workers=0, vendor_auth_configured=True)
        report = q6.run(args)
        self.assertEqual(report["acceptance"], "FAIL")
        self.assertTrue(any(c["name"] == "no_vendor_credentials_required" and
                            not c["passed"] for c in report["checks"]))


if __name__ == "__main__":
    unittest.main()
