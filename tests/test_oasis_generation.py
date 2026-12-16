import sqlite3
import tempfile
import unittest
from pathlib import Path

from src.oasis import OASISBridge
from src.oasis.generation import (
    GeneratedAsset,
    GenerationError,
    GenerationManager,
    IdempotencyConflict,
    InvalidTransition,
    JobState,
)

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + b"\x00" * 32


class FakeProvider:
    provider_id = "fixture-provider"
    provider_version = "1"
    network_policy = "none"
    data_retention = "none"

    def __init__(self, result=None, error=None):
        self.result = result or GeneratedAsset(PNG, "image/png")
        self.error = error
        self.calls = 0

    def generate(self, prompt, config):
        self.calls += 1
        if self.error:
            raise self.error
        return self.result


class OASISGenerationTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        self.library = self.base / "library"
        self.library.mkdir()
        self.state = self.base / "state"
        self.bridge = OASISBridge([self.library], self.base / "bridge-state")
        self.manager = GenerationManager(self.bridge, self.library, self.state)

    def tearDown(self):
        self.tmp.cleanup()

    def test_submit_freezes_config_and_idempotency(self):
        config = {"size": {"width": 256}, "steps": 12}
        first = self.manager.submit("a calm abstract landscape", config, "request-1")
        config["size"]["width"] = 1024
        duplicate = self.manager.submit("a calm abstract landscape", {"size": {"width": 256}, "steps": 12}, "request-1")
        self.assertEqual(first.job_id, duplicate.job_id)
        self.assertEqual(first.config_snapshot["size"]["width"], 256)
        with self.assertRaises(IdempotencyConflict):
            self.manager.submit("different prompt", {"size": {"width": 256}, "steps": 12}, "request-1")

    def test_fake_provider_generates_local_asset_and_imports_through_bridge(self):
        job = self.manager.submit("original prompt", {"seed": 7}, "success-1")
        provider = FakeProvider()
        result = self.manager.run(job.job_id, provider)
        self.assertEqual(result.state, JobState.SUCCEEDED)
        self.assertEqual(provider.calls, 1)
        self.assertEqual(Path(result.output_path).parent, self.library)
        self.assertEqual(Path(result.output_path).read_bytes(), PNG)
        image = self.bridge.get(result.image_id)
        self.assertEqual(image.sha256, result.output_sha256)
        self.assertEqual(result.provenance["provider_id"], "fixture-provider")
        self.assertEqual(result.provenance["telemetry"], False)
        self.assertEqual(result.provenance["network_access_by_orchestrator"], False)
        again = self.manager.run(job.job_id, provider)
        self.assertEqual(again.state, JobState.SUCCEEDED)
        self.assertEqual(provider.calls, 1)

    def test_failure_can_be_explicitly_retried(self):
        job = self.manager.submit("retry prompt", {}, "retry-1")
        failed = self.manager.run(job.job_id, FakeProvider(error=RuntimeError("provider unavailable")))
        self.assertEqual(failed.state, JobState.FAILED)
        self.assertEqual(failed.error_code, "RuntimeError")
        queued = self.manager.retry(job.job_id)
        self.assertEqual(queued.state, JobState.QUEUED)
        completed = self.manager.run(job.job_id, FakeProvider())
        self.assertEqual(completed.state, JobState.SUCCEEDED)
        self.assertEqual(completed.attempt, 2)

    def test_cancelled_job_cannot_run(self):
        job = self.manager.submit("cancel me", {}, "cancel-1")
        cancelled = self.manager.cancel(job.job_id)
        self.assertEqual(cancelled.state, JobState.CANCELLED)
        with self.assertRaises(InvalidTransition):
            self.manager.run(job.job_id, FakeProvider())

    def test_only_failed_jobs_can_be_retried(self):
        job = self.manager.submit("not failed", {}, "retry-invalid")
        with self.assertRaises(InvalidTransition):
            self.manager.retry(job.job_id)

    def test_restart_recovers_interrupted_running_job(self):
        job = self.manager.submit("recover me", {}, "restart-1")
        with sqlite3.connect(self.manager.db_path) as db:
            db.execute("UPDATE generation_jobs SET state='running' WHERE job_id=?", (job.job_id,))
        restarted = GenerationManager(self.bridge, self.library, self.state)
        recovered = restarted.get(job.job_id)
        self.assertEqual(recovered.state, JobState.FAILED)
        self.assertEqual(recovered.error_code, "interrupted")

    def test_output_root_must_be_inside_configured_library(self):
        outside = self.base / "outside"
        outside.mkdir()
        with self.assertRaises(ValueError):
            GenerationManager(self.bridge, outside, self.base / "outside-state")

    def test_signature_and_media_type_must_match(self):
        job = self.manager.submit("bad media declaration", {}, "bad-media-1")
        result = self.manager.run(job.job_id, FakeProvider(GeneratedAsset(PNG, "image/jpeg")))
        self.assertEqual(result.state, JobState.FAILED)
        self.assertEqual(result.error_code, "GenerationError")
        self.assertIsNone(result.image_id)
        self.assertEqual(list(self.library.iterdir()), [])

    def test_output_size_limit_fails_closed(self):
        limited = GenerationManager(self.bridge, self.library, self.base / "limited-state", max_output_bytes=16)
        job = limited.submit("large output", {}, "large-1")
        result = limited.run(job.job_id, FakeProvider())
        self.assertEqual(result.state, JobState.FAILED)
        self.assertEqual(result.error_code, "GenerationError")
        self.assertEqual(list(self.library.iterdir()), [])



    def test_provider_with_external_network_or_retention_is_rejected_before_run(self):
        job = self.manager.submit("local-only contract", {}, "local-policy-1")
        provider = FakeProvider()
        provider.network_policy = "external"
        with self.assertRaises(GenerationError):
            self.manager.run(job.job_id, provider)
        self.assertEqual(self.manager.get(job.job_id).state, JobState.QUEUED)
        provider.network_policy = "none"
        provider.data_retention = "provider_defined"
        with self.assertRaises(GenerationError):
            self.manager.run(job.job_id, provider)
        self.assertEqual(self.manager.get(job.job_id).state, JobState.QUEUED)
        self.assertEqual(provider.calls, 0)

    def test_local_provider_declaration_is_recorded_in_provenance(self):
        job = self.manager.submit("provenance contract", {}, "local-policy-2")
        result = self.manager.run(job.job_id, FakeProvider())
        self.assertEqual(result.state, JobState.SUCCEEDED)
        self.assertEqual(result.provenance["provider_network_policy"], "none")
        self.assertEqual(result.provenance["provider_data_retention"], "none")

if __name__ == "__main__":
    unittest.main()
