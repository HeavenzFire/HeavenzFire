import json
import unittest
from pathlib import Path
import verify

class BuildFreedomPolicyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((Path(__file__).parent / "profiles.json").read_text(encoding="utf-8"))

    def test_baseline_profiles_are_valid(self):
        self.assertEqual([], verify.check_profiles(self.data))

    def test_third_party_origins_cannot_register_service_workers(self):
        data = json.loads(json.dumps(self.data))
        data["profiles"]["muse.ai"]["service_worker_allowed"] = True
        self.assertTrue(any("service worker" in e for e in verify.check_profiles(data)))

    def test_unknown_requests_fail_open(self):
        data = json.loads(json.dumps(self.data))
        data["profiles"]["chatgpt.com"]["userscript"]["unknown_requests"] = "block"
        self.assertTrue(any("fail open" in e for e in verify.check_profiles(data)))

    def test_meta_muse_profile_is_agent_not_video_host(self):
        muse = self.data["profiles"]["muse.ai"]
        self.assertIn("agent_conversations", muse["userscript"]["preserve"])
        self.assertNotIn("video_player", muse["userscript"]["preserve"])
        self.assertFalse(any("video" in x for x in muse["functional_checks"]))

    def test_skiv_has_separate_video_hosting_profile(self):
        skiv = self.data["profiles"]["skiv.com"]
        self.assertIn("video_player_initialization", skiv["userscript"]["preserve"])
        self.assertIn("playback_seek", skiv["functional_checks"])

    def test_owned_origin_requires_explicit_first_party_template(self):
        owned = self.data["profiles"]["owned_origin_template"]
        self.assertTrue(owned["service_worker_allowed"])
        self.assertIn("same_origin_script", owned["service_worker_requirements"])

    def test_evidence_excludes_sensitive_browser_data(self):
        policy = self.data["global_policy"]
        self.assertTrue(policy["no_credentials_or_request_bodies_in_evidence"])
        self.assertTrue(policy["no_external_network_calls_from_verifier"])

    def test_verifier_does_not_claim_live_telemetry_launch(self):
        report = verify.build_evidence([])
        self.assertEqual("NOT_ESTABLISHED", report["live_verification"]["telemetry_blocking_launch"])
        self.assertEqual("NOT_RUN", report["live_verification"]["browser_network_capture"])

if __name__ == "__main__":
    unittest.main(verbosity=2)
