from __future__ import annotations
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from unittest.mock import patch
from src.oasis.video_suite_hf import HuggingFaceLTXSpaceEngine, HostedSpaceError
from src.oasis.video_suite import (
    CapabilityError, ConfigError, EngineRouter, HardwareProfile, InvalidJobTransition,
    InvalidRequest, PRESETS, VideoRequest, VideoSuite, VideoSuiteConfig,
)


class TestEngine:
    engine_id = "test-ffmpeg-engine"
    tasks = ("text-to-video", "image-to-video")
    def __init__(self, ffmpeg, fail=False):
        self.ffmpeg, self.fail = ffmpeg, fail
    def probe(self, task, hardware):
        return {"engine_id": self.engine_id, "kind": "test-only", "tasks": list(self.tasks),
                "available": task in self.tasks, "blockers": [] if task in self.tasks else ["unsupported task"]}
    def generate(self, request, output_path, progress):
        progress(12, "test-engine-start")
        if self.fail:
            raise RuntimeError("intentional unit-test failure")
        subprocess.run([self.ffmpeg, "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                        "color=c=black:s=64x64:d=1", "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                        "-movflags", "+faststart", "-y", str(output_path)], check=True, capture_output=True)
        progress(82, "test-engine-encoded")
        return {"engine_id": self.engine_id, "model": "ffmpeg-test-fixture", "network_policy": "test-only",
                "data_retention": "test-only"}


class VideoSuiteTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.ffmpeg = shutil.which("ffmpeg")
        self.ffprobe = shutil.which("ffprobe")

    def tearDown(self):
        self.temp.cleanup()

    def config(self, **kwargs):
        return VideoSuiteConfig(output_dir=self.root / "out", state_dir=self.root / "state",
                                 ffmpeg=self.ffmpeg, ffprobe=self.ffprobe, **kwargs)

    def local_hardware(self, ram=32, total=8192, free=7000, capability=(8, 6)):
        return HardwareProfile(torch_available=True, cuda_available=True, gpu_name="test NVIDIA GPU",
            cuda_capability=capability, total_vram_mib=total, free_vram_mib=free, system_ram_gib=ram)

    def test_config_rejects_invalid_cloud_configuration(self):
        with self.assertRaises(ConfigError):
            VideoSuiteConfig.from_env({"HEAVENZFIRE_VIDEO_ALLOW_CLOUD": "1"})
        with self.assertRaises(ConfigError):
            VideoSuiteConfig.from_env({"HEAVENZFIRE_VIDEO_ALLOW_CLOUD": "1",
                "HEAVENZFIRE_VIDEO_CLOUD_ENDPOINT": "http://example.test/video",
                "HEAVENZFIRE_VIDEO_CLOUD_TOKEN": "test-secret"})
        with self.assertRaises(ConfigError):
            VideoSuiteConfig.from_env({"HEAVENZFIRE_VIDEO_REQUEST_TIMEOUT": "0"})

    def test_cloud_requires_explicit_opt_in_and_never_exposes_token(self):
        config = VideoSuiteConfig.from_env({"HEAVENZFIRE_VIDEO_ALLOW_CLOUD": "1",
            "HEAVENZFIRE_VIDEO_CLOUD_ENDPOINT": "https://video.example.test/v1/generate",
            "HEAVENZFIRE_VIDEO_CLOUD_TOKEN": "do-not-print-me"})
        self.assertTrue(config.allow_cloud)
        self.assertNotIn("do-not-print-me", repr(config))
        self.assertNotIn("do-not-print-me", json.dumps(config.public_dict()))
        disabled = VideoSuiteConfig.from_env({"HEAVENZFIRE_VIDEO_CLOUD_TOKEN": "inert"})
        self.assertFalse(disabled.allow_cloud)

    def test_hosted_zero_gpu_configuration_is_explicit_and_tokenless(self):
        disabled = VideoSuiteConfig.from_env({})
        self.assertFalse(disabled.allow_hosted)
        enabled = VideoSuiteConfig.from_env({"HEAVENZFIRE_VIDEO_ALLOW_HOSTED": "1"})
        self.assertTrue(enabled.allow_hosted)
        self.assertEqual(enabled.hosted_space_id, "Lightricks/ltx-video-distilled")
        self.assertFalse(hasattr(enabled, "hosted_token"))
        self.assertNotIn("HF_TOKEN", json.dumps(enabled.public_dict()))
        with self.assertRaises(ConfigError):
            VideoSuiteConfig.from_env({"HEAVENZFIRE_VIDEO_HOSTED_SPACE": "https://example.test"})

    def test_request_validation_and_presets(self):
        request = VideoRequest.from_mapping({"prompt": "A red kite over a quiet field", "preset": "preview"})
        self.assertEqual(request.frames, PRESETS["preview"]["frames"])
        with self.assertRaises(InvalidRequest):
            VideoRequest.from_mapping({"prompt": "x", "task": "image-to-video"})
        with self.assertRaises(InvalidRequest):
            VideoRequest.from_mapping({"prompt": "x", "mystery": True})
        with self.assertRaises(InvalidRequest):
            VideoRequest.from_mapping({"prompt": "x", "width": 513})

    def test_image_to_video_requires_local_supported_image(self):
        bad = self.root / "not-image.bin"
        bad.write_bytes(b"not an image")
        with self.assertRaises(InvalidRequest):
            VideoRequest.from_mapping({"task": "image-to-video", "prompt": "animate", "image_path": str(bad)})
        good = self.root / "input.png"
        good.write_bytes(b"\x89PNG\r\n\x1a\n" + b"0" * 16)
        request = VideoRequest.from_mapping({"task": "image-to-video", "prompt": "animate", "image_path": str(good)})
        self.assertEqual(request.image_path, str(good.resolve()))

    def test_missing_torch_is_reported_as_unknown_gpu_capability(self):
        hardware = HardwareProfile(torch_available=False, cuda_available=False, system_ram_gib=32)
        router = EngineRouter(self.config(), hardware)
        status = next(item for item in router.inspect("text-to-video") if item["engine_id"] == "cogvideox-2b-t2v")
        blockers = " ".join(status["blockers"])
        self.assertIn("cannot yet be verified", blockers)
        self.assertIn("VRAM could not be verified", blockers)
        self.assertNotIn("reports no CUDA-capable", blockers)

    def test_auto_router_never_falls_back_to_remote(self):
        config = self.config(allow_hosted=True)
        low = HardwareProfile(torch_available=True, cuda_available=True, gpu_name="GTX 1650 4GB",
            cuda_capability=(7, 5), total_vram_mib=4096, free_vram_mib=3500, system_ram_gib=8)
        router = EngineRouter(config, low)
        statuses = router.inspect("text-to-video")
        self.assertTrue(any("system RAM" in " ".join(s["blockers"]) for s in statuses if s["engine_id"] == "cogvideox-2b-t2v"))
        with self.assertRaises(CapabilityError):
            router.route("text-to-video", "auto")
        with self.assertRaises(CapabilityError):
            router.route("text-to-video", "cloud-http")

    def test_explicit_plugin_routing_and_unknown_engine(self):
        plugin = TestEngine(self.ffmpeg or "ffmpeg")
        router = EngineRouter(self.config(), self.local_hardware(), [plugin])
        self.assertEqual(router.route("text-to-video", plugin.engine_id), plugin)
        with self.assertRaises(CapabilityError):
            router.route("text-to-video", "not-registered")

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg/ffprobe are required")
    def test_durable_job_success_progress_mp4_poster_metadata_receipt(self):
        suite = VideoSuite(self.config(), hardware=self.local_hardware(), plugins=[TestEngine(self.ffmpeg)])
        job = suite.submit({"prompt": "unit test moving scene", "engine": "test-ffmpeg-engine", "preset": "preview"}, "same-request")
        duplicate = suite.submit({"prompt": "unit test moving scene", "engine": "test-ffmpeg-engine", "preset": "preview"}, "same-request")
        self.assertEqual(job["job_id"], duplicate["job_id"])
        self.assertEqual(job["state"], "queued")
        result = suite.run(job["job_id"])
        self.assertEqual(result["state"], "succeeded")
        self.assertEqual(result["progress"], 100)
        self.assertEqual(result["phase"], "complete")
        output = result["output"]
        for key in ("output_path", "poster_path", "metadata_path", "receipt_path"):
            self.assertTrue(Path(output[key]).is_file(), key)
        receipt = json.loads(Path(output["receipt_path"]).read_text(encoding="utf-8"))
        self.assertEqual(receipt["files"]["video.mp4"]["sha256"], output["output_sha256"])
        metadata = json.loads(Path(output["metadata_path"]).read_text(encoding="utf-8"))
        self.assertIsNone(metadata["prompt"])
        self.assertEqual(metadata["task"], "text-to-video")
        self.assertGreater(output["duration_seconds"], 0)
        with self.assertRaises(InvalidJobTransition):
            suite.cancel(job["job_id"])

    def test_queue_cancel_retry_and_failed_engine_are_real_states(self):
        engine = TestEngine(self.ffmpeg or "ffmpeg", fail=True)
        suite = VideoSuite(self.config(), hardware=self.local_hardware(), plugins=[engine])
        cancelled = suite.submit({"prompt": "cancel me", "engine": "test-ffmpeg-engine"})
        self.assertEqual(suite.cancel(cancelled["job_id"])["state"], "cancelled")
        job = suite.submit({"prompt": "must fail honestly", "engine": "test-ffmpeg-engine"})
        failed = suite.run(job["job_id"])
        self.assertEqual(failed["state"], "failed")
        self.assertEqual(failed["error_code"], "RuntimeError")
        self.assertTrue((self.root / "out" / job["job_id"] / "attempt-001" / "failure.json").is_file())
        self.assertEqual(suite.queue.retry(job["job_id"])["state"], "queued")
        engine.fail = False
        again = suite.run(job["job_id"])
        self.assertEqual(again["state"], "succeeded")
        self.assertEqual(again["attempt"], 2)
        self.assertIn("attempt-002", again["output"]["output_path"])

    def test_no_available_engine_fails_without_creating_video(self):
        suite = VideoSuite(self.config(), hardware=HardwareProfile(system_ram_gib=8))
        job = suite.submit({"prompt": "not a fallback", "engine": "auto"})
        result = suite.run(job["job_id"])
        self.assertEqual(result["state"], "failed")
        self.assertEqual(result["error_code"], "CapabilityError")
        self.assertIn("wan21-t2v-1.3b", result["error_detail"])
        self.assertIsNone(result["output"])

    def test_idempotency_conflict_is_rejected(self):
        suite = VideoSuite(self.config(), hardware=HardwareProfile(system_ram_gib=8))
        suite.submit({"prompt": "first"}, "fixed-key")
        with self.assertRaises(Exception):
            suite.submit({"prompt": "different"}, "fixed-key")



class FakeResponse:
    def __init__(self, *, status_code=200, payload=None, content=b"", url="https://lightricks-ltx-video-distilled.hf.space/gradio_api/file=/tmp/clip.mp4", headers=None):
        self.status_code = status_code
        self._payload = payload
        self._content = content
        self.url = url
        self.headers = headers or {"content-length": str(len(content))}
        self.text = ""
    def json(self):
        return self._payload
    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")
    def iter_bytes(self):
        yield self._content


class FakeStream:
    def __init__(self, lines):
        self.status_code = 200
        self.lines = lines
    def __enter__(self):
        return self
    def __exit__(self, *args):
        return False
    def iter_lines(self):
        yield from self.lines


class FakeHTTPXClient:
    def __init__(self, **kwargs):
        self.kwargs = kwargs
        self.calls = []
        self.closed = False
        self.uploaded = []
        self.joined = []
    def get(self, url, **kwargs):
        self.calls.append(("GET", url, kwargs))
        if url.endswith("/config"):
            return FakeResponse(payload={
                "api_prefix": "/gradio_api",
                "dependencies": [
                    {"id": 14, "api_name": "text_to_video"},
                    {"id": 15, "api_name": "image_to_video"},
                ],
            }, url=url)
        return FakeResponse(content=b"\x00\x00\x00\x18ftypisom" + b"test-video")
    def post(self, url, **kwargs):
        self.calls.append(("POST", url, kwargs))
        if url.endswith("/upload"):
            self.uploaded.append(kwargs)
            return FakeResponse(payload=[{"path": "uploaded/image.png"}], url=url)
        if url.endswith("/queue/join"):
            self.joined.append(kwargs["json"])
            return FakeResponse(payload={"event_id": "unit-event"}, url=url)
        raise AssertionError("unexpected POST " + url)
    def stream(self, method, url, **kwargs):
        self.calls.append((method, url, kwargs))
        event = {"msg": "process_completed", "success": True,
                 "output": {"data": [{"video": {"path": "/tmp/gradio/clip.mp4",
                   "url": "/gradio_api/file=/tmp/gradio/clip.mp4"}}, 42]}}
        return FakeStream(["data: " + json.dumps({"msg": "process_starts"}),
                           "data: " + json.dumps({"msg": "process_generating"}),
                           "data: " + json.dumps(event)])
    def close(self):
        self.closed = True


class HostedVideoSpaceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.ffmpeg = self.root / "ffmpeg"
        self.ffprobe = self.root / "ffprobe"
        self.ffmpeg.write_bytes(b"test placeholder; not executed")
        self.ffprobe.write_bytes(b"test placeholder; not executed")
        self.config = VideoSuiteConfig(output_dir=self.root / "out", state_dir=self.root / "state",
            ffmpeg=str(self.ffmpeg), ffprobe=str(self.ffprobe), allow_hosted=True,
            hosted_space_id="Lightricks/ltx-video-distilled")
        self.clients = []
    def tearDown(self):
        self.temp.cleanup()
    def engine(self):
        def factory(**kwargs):
            client = FakeHTTPXClient(**kwargs)
            self.clients.append(client)
            return client
        return HuggingFaceLTXSpaceEngine(self.config, client_factory=factory)
    def test_hosted_text_to_video_uses_named_gradio_endpoint_and_one_session(self):
        engine = self.engine()
        request = VideoRequest.from_mapping({"task": "text-to-video", "prompt": "A kite in the sky", "preset": "preview"})
        output = self.root / "hosted.mp4"
        phases = []
        result = engine.generate(request, output, lambda pct, phase: phases.append((pct, phase)))
        client = self.clients[0]
        self.assertTrue(client.kwargs["http2"])
        self.assertTrue(client.closed)
        self.assertEqual(len(self.clients), 1)
        self.assertEqual(client.joined[0]["fn_index"], 14)
        self.assertEqual(client.joined[0]["data"][6], "text-to-video")
        self.assertFalse(client.joined[0]["data"][10])
        self.assertEqual(result["space_api"], "text_to_video")
        self.assertEqual(result["gpu"], "Hugging Face ZeroGPU large (default)")
        self.assertEqual(result["gpu_quota_multiplier"], 1)
        self.assertEqual(result["reserved_gpu_seconds"], 60)
        self.assertEqual(output.read_bytes()[4:8], b"ftyp")
        self.assertIn("zero-gpu-inference-started", [phase for _, phase in phases])
        api_calls = [call for call in client.calls if "/config" in call[1] or "/queue/" in call[1]]
        self.assertTrue(all("lightricks-ltx-video-distilled.hf.space" in call[1] for call in api_calls))
    def test_hosted_image_to_video_uploads_image_and_passes_gradio_filedata(self):
        engine = self.engine()
        image = self.root / "start.png"
        image.write_bytes(b"\x89PNG\r\n\x1a\n" + b"x" * 20)
        request = VideoRequest.from_mapping({"task": "image-to-video", "prompt": "Animate gently",
            "image_path": str(image), "preset": "preview"})
        output = self.root / "hosted-i2v.mp4"
        result = engine.generate(request, output, lambda *_: None)
        client = self.clients[0]
        self.assertEqual(client.joined[0]["fn_index"], 15)
        image_data = client.joined[0]["data"][2]
        self.assertEqual(image_data["path"], "uploaded/image.png")
        self.assertEqual(image_data["meta"]["_type"], "gradio.FileData")
        self.assertTrue(client.uploaded)
        self.assertEqual(result["space_api"], "image_to_video")
        self.assertTrue(output.is_file())
    def test_hosted_free_route_blocks_long_clip_before_network(self):
        engine = self.engine()
        request = VideoRequest.from_mapping({"task": "text-to-video", "prompt": "too long",
            "frames": 81, "fps": 8})
        with self.assertRaises(HostedSpaceError):
            engine.generate(request, self.root / "blocked.mp4", lambda *_: None)
        self.assertEqual(self.clients, [])
    def test_hosted_probe_reports_missing_ffmpeg_and_ffprobe(self):
        missing_codecs = VideoSuiteConfig(output_dir=self.root / "out", state_dir=self.root / "state",
            ffmpeg=None, ffprobe=None, allow_hosted=True)
        engine = HuggingFaceLTXSpaceEngine(missing_codecs, client_factory=lambda **kwargs: self.fail("probe opened a network client"))
        status = engine.probe("text-to-video", HardwareProfile())
        self.assertFalse(status["available"])
        blockers = " ".join(status["blockers"])
        self.assertIn("FFmpeg is unavailable", blockers)
        self.assertIn("ffprobe is unavailable", blockers)

    def test_hosted_route_requires_explicit_opt_in(self):
        disabled_config = VideoSuiteConfig(output_dir=self.root / "out", state_dir=self.root / "state",
            ffmpeg=None, ffprobe=None, allow_hosted=False)
        engine = HuggingFaceLTXSpaceEngine(disabled_config, client_factory=lambda **kwargs: self.fail("network client created"))
        request = VideoRequest.from_mapping({"prompt": "no network"})
        with self.assertRaises(HostedSpaceError):
            engine.generate(request, self.root / "disabled.mp4", lambda *_: None)


if __name__ == "__main__":
    unittest.main(verbosity=2)
