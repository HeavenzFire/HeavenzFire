import json
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError

from creator_studio.core import (
    CreatorStudio, StudioConfig, LocalDraftProvider, OfflineMockProvider,
    ProviderRegistry, ProviderError, UnsupportedMediaType, IdempotencyConflict,
    JobState, MediaType, ProviderResult,
)
from creator_studio.server import CreatorStudioHTTPServer, handler_for


class FailingLocalProvider:
    provider_id = "failing-local"
    provider_version = "1"
    network_policy = "none"
    data_retention = "none"
    supported_media = frozenset({MediaType.TEXT})

    def generate(self, prompt, media_type, config):
        raise RuntimeError("private exception detail must not leak")


class BadNetworkProvider:
    provider_id = "remote"
    provider_version = "1"
    network_policy = "internet"
    data_retention = "unknown"
    supported_media = frozenset({MediaType.IMAGE})

    def generate(self, prompt, media_type, config):
        raise AssertionError("must never execute")


class CreatorStudioTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        registry = ProviderRegistry()
        registry.register(LocalDraftProvider())
        registry.register(OfflineMockProvider())
        self.studio = CreatorStudio(StudioConfig(Path(self.tmp.name)), registry)

    def test_defaults_are_telemetry_and_external_off(self):
        status = self.studio.status()
        self.assertFalse(status["telemetry"])
        self.assertFalse(status["external_providers_enabled"])
        self.assertFalse(StudioConfig(Path(self.tmp.name)).telemetry_enabled)
        self.assertFalse(StudioConfig(Path(self.tmp.name)).external_providers_enabled)

    def test_config_rejects_telemetry_and_external_enablement(self):
        with self.assertRaisesRegex(ValueError, "telemetry"):
            StudioConfig(Path(self.tmp.name), telemetry_enabled=True)
        with self.assertRaisesRegex(ValueError, "external"):
            StudioConfig(Path(self.tmp.name), external_providers_enabled=True)

    def test_registry_rejects_duplicate_and_network_provider(self):
        with self.assertRaisesRegex(ProviderError, "already_registered"):
            self.studio.registry.register(LocalDraftProvider())
        with self.assertRaisesRegex(ProviderError, "network_policy"):
            self.studio.registry.register(BadNetworkProvider())

    def test_media_routing_all_five_types(self):
        for kind in MediaType:
            provider = self.studio.registry.resolve(kind, "offline-mock")
            self.assertIn(kind, provider.supported_media)
        self.assertEqual(self.studio.registry.resolve(MediaType.CODE).provider_id, "local-draft")
        self.assertEqual(self.studio.registry.resolve(MediaType.IMAGE).provider_id, "offline-mock")
        local_only = ProviderRegistry()
        local_only.register(LocalDraftProvider())
        with self.assertRaises(UnsupportedMediaType):
            local_only.resolve(MediaType.IMAGE)

    def test_local_draft_lifecycle_and_integrity(self):
        job = self.studio.submit("code", 'print("creator")', "key-1")
        self.assertEqual(job.state, JobState.QUEUED)
        complete = self.studio.run(job.job_id)
        self.assertEqual(complete.state, JobState.SUCCEEDED)
        data, media = self.studio.artifact(job.job_id)
        self.assertEqual(data, b'print("creator")')
        self.assertEqual(media, "text/plain; charset=utf-8")
        self.assertEqual(self.studio.get(job.job_id).output_sha256, complete.output_sha256)

    def test_mock_provider_is_explicit_and_not_media(self):
        job = self.studio.submit("image", "a mountain", "key-2", "offline-mock")
        done = self.studio.run(job.job_id)
        data, media = self.studio.artifact(job.job_id)
        self.assertEqual(done.state, JobState.SUCCEEDED)
        self.assertEqual(media, "application/vnd.heavenzfire.creator-mock+json")
        self.assertTrue(json.loads(data)["mock"])

    def test_idempotency_and_conflict(self):
        first = self.studio.submit("text", "same", "same-key")
        again = self.studio.submit("text", "same", "same-key")
        self.assertEqual(first.job_id, again.job_id)
        with self.assertRaises(IdempotencyConflict):
            self.studio.submit("text", "different", "same-key")

    def test_errors_for_invalid_media_prompt_and_missing_job(self):
        with self.assertRaises(UnsupportedMediaType):
            self.studio.submit("3d", "prompt", "key-3")
        with self.assertRaises(ValueError):
            self.studio.submit("text", "  ", "key-4")
        with self.assertRaises(KeyError):
            self.studio.get("missing")

    def test_provider_failure_has_deterministic_non_sensitive_code(self):
        self.studio.registry.register(FailingLocalProvider())
        job = self.studio.submit("text", "fail safely", "key-fail", "failing-local")
        failed = self.studio.run(job.job_id)
        self.assertEqual(failed.state, JobState.FAILED)
        self.assertEqual(failed.error_code, "provider_execution_failed")
        self.assertNotIn("private exception", failed.error_code)

    def test_artifact_not_ready_before_run(self):
        job = self.studio.submit("text", "draft", "key-5")
        with self.assertRaisesRegex(Exception, "artifact_not_ready"):
            self.studio.artifact(job.job_id)

    def test_run_is_single_transition(self):
        job = self.studio.submit("text", "draft", "key-6")
        self.studio.run(job.job_id)
        with self.assertRaisesRegex(Exception, "job_not_queued"):
            self.studio.run(job.job_id)

    def test_http_api_submit_run_status_and_artifact(self):
        server = CreatorStudioHTTPServer(("127.0.0.1", 0), handler_for(self.studio), self.studio)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        base = f"http://127.0.0.1:{server.server_address[1]}"
        request = Request(base + "/v1/jobs", data=json.dumps({
            "media_type": "text", "prompt": "hello api", "idempotency_key": "http-key"
        }).encode(), headers={"Content-Type": "application/json"}, method="POST")
        with urlopen(request) as response:
            created = json.loads(response.read())
            self.assertEqual(response.status, 202)
        run = Request(base + f"/v1/jobs/{created['job_id']}/run",
                      data=b"{}", headers={"Content-Type": "application/json"}, method="POST")
        with urlopen(run) as response:
            self.assertEqual(json.loads(response.read())["state"], "succeeded")
        with urlopen(base + f"/v1/artifacts/{created['job_id']}") as response:
            self.assertEqual(response.read(), b"hello api")

    def test_http_rejects_untrusted_host_header(self):
        server = CreatorStudioHTTPServer(("127.0.0.1", 0), handler_for(self.studio), self.studio)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        request = Request(f"http://127.0.0.1:{server.server_address[1]}/v1/status",
                          headers={"Host": "attacker.invalid"})
        with self.assertRaises(HTTPError) as caught:
            urlopen(request)
        self.assertEqual(caught.exception.code, 403)

    def test_http_rejects_non_json_post(self):
        server = CreatorStudioHTTPServer(("127.0.0.1", 0), handler_for(self.studio), self.studio)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        request = Request(f"http://127.0.0.1:{server.server_address[1]}/v1/jobs",
                          data=b'{"media_type":"text","prompt":"x"}',
                          headers={"Content-Type": "text/plain"}, method="POST")
        with self.assertRaises(HTTPError) as caught:
            urlopen(request)
        self.assertEqual(caught.exception.code, 400)

    def test_http_server_rejects_non_loopback_bind(self):
        with self.assertRaisesRegex(ValueError, "loopback"):
            CreatorStudioHTTPServer(("0.0.0.0", 0), handler_for(self.studio), self.studio)


if __name__ == "__main__":
    unittest.main()
