import json
import tempfile
import unittest
from pathlib import Path

from src.oasis import OASISBridge, OASISExperience
from src.oasis.generation import GeneratedAsset, GenerationError, GenerationManager, JobState

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + b"\x00" * 32


class FakeProvider:
    provider_id = "oasis-test-fixture"
    provider_version = "1"
    network_policy = "none"
    data_retention = "none"

    def __init__(self):
        self.calls = 0

    def generate(self, prompt, config):
        self.calls += 1
        return GeneratedAsset(PNG, "image/png")


class OASISExperienceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        self.library = self.base / "library"
        self.library.mkdir()
        self.bridge = OASISBridge([self.library], self.base / "bridge-state")
        self.manager = GenerationManager(self.bridge, self.library, self.base / "generation-state")
        self.experience = OASISExperience(self.bridge, self.manager)

    def tearDown(self):
        self.tmp.cleanup()

    def write_png(self, name="one.png"):
        path = self.library / name
        path.write_bytes(PNG)
        return path

    def test_status_declares_local_facade_without_provider_or_live_generation(self):
        status = self.experience.status()
        self.assertEqual(status["schema"], "heavenzfire.oasis.experience.v1")
        self.assertEqual(status["mode"], "local-only")
        self.assertFalse(status["network_access_by_facade"])
        self.assertFalse(status["telemetry"])
        self.assertFalse(status["provider_bundled"])
        self.assertTrue(status["provider_injection_required"])
        self.assertFalse(status["live_generation"])
        self.assertFalse(status["image_decoding"])

    def test_wall_and_search_return_provenance_without_absolute_cache_paths(self):
        self.write_png()
        self.bridge.ingest(self.library / "one.png")
        records = self.experience.wall(limit=1)
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0]["media_type"], "image/png")
        self.assertEqual(records[0]["provenance"]["method"], "local-file-ingest")
        encoded = json.dumps(records)
        self.assertNotIn("cache_path", encoded)
        self.assertNotIn(self.base.as_posix(), encoded)
        self.assertEqual(len(self.experience.search("one.png")), 1)

    def test_verified_open_returns_the_verified_handle(self):
        self.write_png()
        record = self.bridge.ingest(self.library / "one.png")
        with self.experience.open_verified(record.image_id) as stream:
            self.assertEqual(stream.read(), PNG)

    def test_generation_job_lifecycle_runs_only_with_explicit_test_provider(self):
        job = self.experience.submit_generation("a test landscape", {"size": "small"}, "experience-job-1")
        self.assertEqual(self.experience.get_generation(job.job_id).state, JobState.QUEUED)
        provider = FakeProvider()
        result = self.experience.run_generation(job.job_id, provider=provider)
        self.assertEqual(result.state, JobState.SUCCEEDED)
        self.assertEqual(provider.calls, 1)
        self.assertEqual(result.provenance["telemetry"], False)
        self.assertEqual(result.provenance["network_access_by_orchestrator"], False)
        self.assertEqual(self.experience.get(result.image_id)["sha256"], result.output_sha256)

    def test_adapter_declaring_external_network_is_rejected_before_execution(self):
        job = self.experience.submit_generation("must remain queued", {}, "experience-external-1")
        provider = FakeProvider()
        provider.network_policy = "external"
        with self.assertRaises(GenerationError):
            self.experience.run_generation(job.job_id, provider=provider)
        self.assertEqual(provider.calls, 0)
        self.assertEqual(self.experience.get_generation(job.job_id).state, JobState.QUEUED)

    def test_generation_manager_must_share_the_same_bridge(self):
        other_root = self.base / "other-library"
        other_root.mkdir()
        other_bridge = OASISBridge([other_root], self.base / "other-bridge-state")
        other_manager = GenerationManager(other_bridge, other_root, self.base / "other-generation-state")
        with self.assertRaisesRegex(ValueError, "same OASIS bridge"):
            OASISExperience(self.bridge, other_manager)


if __name__ == "__main__":
    unittest.main()
