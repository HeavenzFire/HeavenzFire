import base64
import io
import json
import unittest

from capability_independence.diffusion_mesh import (
    DiffusionError,
    InvalidGenerationResponse,
    LocalEndpointRequired,
    OpenAICompatibleLocalImageProvider,
    implemented_image_providers,
    provider_catalog,
)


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
            seen["method"] = request.method
            seen["body"] = json.loads(request.data.decode("utf-8"))
            return FakeResponse(json.dumps({
                "data": [{"b64_json": base64.b64encode(png).decode("ascii")}]
            }).encode("utf-8"))

        provider = OpenAICompatibleLocalImageProvider("stable-diffusion-cpp", opener=opener)
        result = provider.generate("a red fox", "local-sdxl", size="512x512", quality="exact")
        self.assertEqual(seen["url"], "http://127.0.0.1:30000/v1/images/generations")
        self.assertEqual(seen["method"], "POST")
        self.assertEqual(seen["body"]["quality"], "exact")
        self.assertEqual(seen["body"]["response_format"], "b64_json")
        self.assertEqual(result.images, (png,))
        self.assertEqual(result.provider_id, "stable-diffusion-cpp")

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

    def test_transport_failure_is_reported_without_remote_fallback(self):
        def fail(request, timeout):
            raise OSError("offline")
        provider = OpenAICompatibleLocalImageProvider("sglang-diffusion", opener=fail)
        with self.assertRaises(DiffusionError):
            provider.generate("prompt", "model")


if __name__ == "__main__":
    unittest.main()
