from __future__ import annotations
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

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
        config = self.config()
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


if __name__ == "__main__":
    unittest.main(verbosity=2)
