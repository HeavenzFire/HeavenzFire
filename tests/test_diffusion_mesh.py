import base64
import importlib.util
import io
import json
import sys
import unittest
from pathlib import Path

module_path = Path(__file__).resolve().parents[1] / "capability_independence" / "diffusion_mesh.py"
spec = importlib.util.spec_from_file_location("heavenzfire_diffusion_mesh_tested", module_path)
diffusion_mesh = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = diffusion_mesh
spec.loader.exec_module(diffusion_mesh)
DiffusionError = diffusion_mesh.DiffusionError
InvalidGenerationResponse = diffusion_mesh.InvalidGenerationResponse
LocalEndpointRequired = diffusion_mesh.LocalEndpointRequired
OpenAICompatibleLocalImageProvider = diffusion_mesh.OpenAICompatibleLocalImageProvider
implemented_image_providers = diffusion_mesh.implemented_image_providers
provider_catalog = diffusion_mesh.provider_catalog
OpenAIVideoJobProvider = diffusion_mesh.OpenAIVideoJobProvider
LightX2VLocalProvider = diffusion_mesh.LightX2VLocalProvider
ComfyUILocalWorkflowProvider = diffusion_mesh.ComfyUILocalWorkflowProvider
implemented_video_providers = diffusion_mesh.implemented_video_providers
implemented_task_providers = diffusion_mesh.implemented_task_providers
implemented_workflow_providers = diffusion_mesh.implemented_workflow_providers


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()


class DiffusionMeshTests(unittest.TestCase):
    def test_catalog_separates_runtimes_from_optimization_libraries(self):
        catalog = {item.provider_id: item for item in provider_catalog()}
        self.assertIn("sglang-diffusion", catalog)
        self.assertIn("stable-diffusion-cpp", catalog)
        self.assertEqual(catalog["nunchaku"].role, "optimization-library")
        self.assertEqual(catalog["sageattention"].role, "kernel-library")
        self.assertEqual(catalog["stable-audio-tools"].adapter_status, "disabled-license-review")
        self.assertEqual(set(implemented_image_providers()), {"sglang-diffusion", "stable-diffusion-cpp"})
        self.assertEqual(set(implemented_video_providers()), {"sglang-diffusion", "fastvideo"})
        self.assertEqual(set(implemented_task_providers()), {"lightx2v"})
        self.assertEqual(set(implemented_workflow_providers()), {"comfyui"})

    def test_remote_and_non_http_endpoints_are_rejected(self):
        for url in (
            "https://127.0.0.1:30000/v1",
            "http://192.168.1.20:30000/v1",
            "http://example.com/v1",
            "http://user:pass@127.0.0.1/v1",
            "http://127.0.0.1/v1?token=x",
        ):
            with self.subTest(url=url), self.assertRaises(LocalEndpointRequired):
                OpenAICompatibleLocalImageProvider("sglang-diffusion", url)

    def test_only_providers_with_verified_api_contract_can_be_instantiated(self):
        with self.assertRaises(ValueError):
            OpenAICompatibleLocalImageProvider("fastvideo")

    def test_health_uses_local_v1_models_endpoint(self):
        seen = {}

        def opener(request, timeout):
            seen["url"] = request.full_url
            seen["timeout"] = timeout
            return FakeResponse(b'{"data":[{"id":"local-model"}]}')

        provider = OpenAICompatibleLocalImageProvider("sglang-diffusion", opener=opener)
        result = provider.health()
        self.assertEqual(seen["url"], "http://127.0.0.1:30000/v1/models")
        self.assertTrue(result["available"])
        self.assertEqual(result["model_count"], 1)

    def test_generate_decodes_images_and_sends_explicit_quality(self):
        seen = {}
        png = b"\x89PNG\r\n\x1a\n"

        def opener(request, timeout):
            seen["url"] = request.full_url
            seen["method"] = request.get_method()
            seen["body"] = json.loads(request.data.decode("utf-8"))
            return FakeResponse(json.dumps({
                "data": [{"b64_json": base64.b64encode(png).decode("ascii")}]
            }).encode("utf-8"))

        provider = OpenAICompatibleLocalImageProvider("sglang-diffusion", opener=opener)
        result = provider.generate("a red fox", "local-sdxl", size="512x512", quality="exact")
        self.assertEqual(seen["url"], "http://127.0.0.1:30000/v1/images/generations")
        self.assertEqual(seen["method"], "POST")
        self.assertEqual(seen["body"]["quality"], "exact")
        self.assertEqual(seen["body"]["response_format"], "b64_json")
        self.assertEqual(result.images, (png,))
        self.assertEqual(result.provider_id, "sglang-diffusion")

    def test_stable_diffusion_cpp_uses_only_shared_openai_fields(self):
        seen = {}
        png = b"\\x89PNG\\r\\n\\x1a\\n"

        def opener(request, timeout):
            seen["body"] = json.loads(request.data.decode("utf-8"))
            return FakeResponse(json.dumps({
                "data": [{"b64_json": base64.b64encode(png).decode("ascii")}]
            }).encode("utf-8"))

        provider = OpenAICompatibleLocalImageProvider("stable-diffusion-cpp", opener=opener)
        provider.generate("a blue heron", "local-model")
        self.assertNotIn("quality", seen["body"])
        self.assertNotIn("task_type", seen["body"])
        with self.assertRaises(ValueError):
            provider.generate("a blue heron", "local-model", quality="exact")

    def test_generation_rejects_invalid_request_and_malformed_response(self):
        provider = OpenAICompatibleLocalImageProvider(
            "sglang-diffusion",
            opener=lambda request, timeout: FakeResponse(b'{"data": []}'),
        )
        with self.assertRaises(ValueError):
            provider.generate("", "model")
        with self.assertRaises(ValueError):
            provider.generate("prompt", "model", n=0)
        with self.assertRaises(InvalidGenerationResponse):
            provider.generate("prompt", "model")


    def test_fastvideo_video_job_lifecycle_uses_documented_routes(self):
        seen = []
        def opener(request, timeout):
            seen.append((request.full_url, request.get_method(), request.data))
            if request.get_method() == "POST":
                return FakeResponse(b'{"id":"job-1","status":"queued"}')
            if request.full_url.endswith("/content"):
                return FakeResponse(b"video-bytes")
            return FakeResponse(b'{"id":"job-1","status":"completed"}')

        provider = OpenAIVideoJobProvider("fastvideo", opener=opener)
        created = provider.create_video("a fox in snow", "fasth3")
        self.assertEqual(created["id"], "job-1")
        self.assertEqual(seen[0][0], "http://127.0.0.1:8000/v1/videos")
        self.assertEqual(json.loads(seen[0][2].decode("utf-8"))["model"], "fasth3")
        self.assertEqual(provider.retrieve_video("job-1")["status"], "completed")
        self.assertEqual(provider.download_video("job-1"), b"video-bytes")

    def test_sglang_video_job_includes_explicit_task_type(self):
        seen = {}
        def opener(request, timeout):
            seen["body"] = json.loads(request.data.decode("utf-8"))
            return FakeResponse(b'{"id":"sg-job","status":"queued"}')
        provider = OpenAIVideoJobProvider("sglang-diffusion", opener=opener)
        provider.create_video("a mountain storm", "wan-local", task_type="t2v")
        self.assertEqual(seen["body"]["task_type"], "t2v")

    def test_lightx2v_task_api_supports_image_and_video_contract(self):
        seen = {}
        def opener(request, timeout):
            seen["url"] = request.full_url
            seen["body"] = json.loads(request.data.decode("utf-8")) if request.data else None
            if request.get_method() == "POST":
                return FakeResponse(b'{"task_id":"lx-task","status":"PENDING"}')
            if request.full_url.endswith("/result"):
                return FakeResponse(b"lightx2v-output")
            return FakeResponse(b'{"task_id":"lx-task","status":"COMPLETED"}')
        provider = LightX2VLocalProvider(opener=opener)
        result = provider.create_task("video", "t2av", "fox in forest", num_frames=124, size=(544, 960))
        self.assertEqual(result["task_id"], "lx-task")
        self.assertEqual(seen["url"], "http://127.0.0.1:8000/v1/tasks/video/")
        self.assertEqual(seen["body"]["size"], [544, 960])
        self.assertEqual(provider.task_status("lx-task")["status"], "COMPLETED")
        self.assertEqual(provider.task_result("lx-task"), b"lightx2v-output")
        with self.assertRaises(ValueError):
            provider.create_task("audio", "t2av", "prompt")

    def test_comfyui_workflow_submission_history_and_output(self):
        seen = []
        def opener(request, timeout):
            seen.append((request.full_url, request.get_method(), request.data))
            if request.full_url.endswith("/prompt"):
                return FakeResponse(b'{"prompt_id":"prompt-1","number":1}')
            if "/history/" in request.full_url:
                return FakeResponse(b'{"prompt-1":{"outputs":{}}}')
            return FakeResponse(b"comfy-output")
        provider = ComfyUILocalWorkflowProvider(opener=opener)
        result = provider.submit_workflow({"3": {"class_type": "KSampler", "inputs": {}}}, client_id="client-1")
        self.assertEqual(result["prompt_id"], "prompt-1")
        submitted = json.loads(seen[0][2].decode("utf-8"))
        self.assertIn("prompt", submitted)
        self.assertEqual(provider.history("prompt-1")["prompt-1"]["outputs"], {})
        self.assertEqual(provider.download_output("image.png"), b"comfy-output")
        with self.assertRaises(ValueError):
            provider.download_output("../secret.png")

    def test_transport_failure_is_reported_without_remote_fallback(self):
        def fail(request, timeout):
            raise OSError("offline")
        provider = OpenAICompatibleLocalImageProvider("sglang-diffusion", opener=fail)
        with self.assertRaises(DiffusionError):
            provider.generate("prompt", "model")


if __name__ == "__main__":
    unittest.main()
