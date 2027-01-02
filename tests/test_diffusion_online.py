import base64
import io
import json
import os
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from capability_independence.diffusion_online import (
    InvalidRemoteResponse, RemoteEndpointRequired, RemoteInferenceError,
    RemoteSGLangDiffusionProvider, remote_provider_from_environment, validate_remote_base_url,
)

HOST = "inference.example.net"
BASE = "https://" + HOST + "/v1"
TOKEN = "test-runtime-token-never-log-this"

class FakeResponse(io.BytesIO):
    def __enter__(self): return self
    def __exit__(self, *args): self.close()

class RemoteDiffusionTests(unittest.TestCase):
    def test_remote_policy_requires_exact_https_allowlist(self):
        self.assertEqual(validate_remote_base_url(BASE, [HOST]), BASE)
        for url, hosts in [
            ("http://" + HOST + "/v1", [HOST]),
            (BASE, []),
            (BASE, ["*.example.net"]),
            (BASE, ["other.example.net"]),
            ("https://user:pass@" + HOST + "/v1", [HOST]),
            ("https://" + HOST + "/v1?token=x", [HOST]),
            ("https://" + HOST + "/v1#fragment", [HOST]),
            ("https://" + HOST + ":8443/v1", [HOST]),
            ("https://" + HOST + "/api", [HOST]),
        ]:
            with self.subTest(url=url, hosts=hosts), self.assertRaises(RemoteEndpointRequired):
                validate_remote_base_url(url, hosts)

    def test_environment_factory_is_explicit_and_uses_runtime_values(self):
        with patch.dict(os.environ, {
            "HF_DIFFUSION_REMOTE_BASE_URL": "",
            "HF_DIFFUSION_REMOTE_ALLOWED_HOSTS": "",
            "HF_DIFFUSION_REMOTE_API_KEY": "",
        }, clear=False):
            with self.assertRaises(RemoteEndpointRequired):
                remote_provider_from_environment()
        with patch.dict(os.environ, {
            "HF_DIFFUSION_REMOTE_BASE_URL": BASE,
            "HF_DIFFUSION_REMOTE_ALLOWED_HOSTS": HOST,
            "HF_DIFFUSION_REMOTE_API_KEY": TOKEN,
        }, clear=False):
            provider = remote_provider_from_environment()
            self.assertEqual(provider.base_url, BASE)

    def test_constructor_requires_runtime_token_and_bounded_timeout(self):
        with self.assertRaises(ValueError):
            RemoteSGLangDiffusionProvider(BASE, allowed_hosts=[HOST], api_key="")
        with self.assertRaises(ValueError):
            RemoteSGLangDiffusionProvider(BASE, allowed_hosts=[HOST], api_key=TOKEN, timeout_seconds=0)

    def test_remote_image_request_is_authenticated_and_decodes_b64(self):
        seen = {}
        png = b"\x89PNG\r\n\x1a\n"
        def opener(request, timeout):
            seen.update(url=request.full_url, method=request.get_method(),
                        auth=request.get_header("Authorization"), timeout=timeout,
                        payload=json.loads(request.data.decode()))
            return FakeResponse(json.dumps({"data":[{"b64_json":base64.b64encode(png).decode()}]}).encode())
        provider = RemoteSGLangDiffusionProvider(BASE, allowed_hosts=[HOST], api_key=TOKEN, opener=opener)
        self.assertEqual(provider.generate_image("a red fox", "qwen-image"), (png,))
        self.assertEqual(seen["url"], BASE + "/images/generations")
        self.assertEqual(seen["method"], "POST")
        self.assertEqual(seen["auth"], "Bearer " + TOKEN)
        self.assertEqual(seen["payload"]["task_type"], "t2i")
        self.assertEqual(seen["payload"]["response_format"], "b64_json")

    def test_health_uses_authenticated_models_endpoint(self):
        seen = {}
        def opener(request, timeout):
            seen["auth"] = request.get_header("Authorization")
            return FakeResponse(b'{"data":[{"id":"qwen-image"}]}')
        provider = RemoteSGLangDiffusionProvider(BASE, allowed_hosts=[HOST], api_key=TOKEN, opener=opener)
        self.assertEqual(provider.health()["model_count"], 1)
        self.assertEqual(seen["auth"], "Bearer " + TOKEN)

    def test_video_job_create_retrieve_download(self):
        seen = []
        def opener(request, timeout):
            seen.append((request.full_url, request.get_method(), request.get_header("Authorization")))
            if request.get_method() == "POST":
                return FakeResponse(b'{"id":"video-1","status":"queued"}')
            if request.full_url.endswith("/content"):
                return FakeResponse(b"video-bytes")
            return FakeResponse(b'{"id":"video-1","status":"completed"}')
        provider = RemoteSGLangDiffusionProvider(BASE, allowed_hosts=[HOST], api_key=TOKEN, opener=opener)
        self.assertEqual(provider.create_video("storm over hills", "wan", task_type="t2v")["id"], "video-1")
        self.assertEqual(provider.retrieve_video("video-1")["status"], "completed")
        self.assertEqual(provider.download_video("video-1"), b"video-bytes")
        self.assertEqual([x[0] for x in seen], [BASE + "/videos", BASE + "/videos/video-1", BASE + "/videos/video-1/content"])
        self.assertTrue(all(x[2] == "Bearer " + TOKEN for x in seen))

    def test_rejects_bad_job_ids_and_malformed_image_payloads(self):
        provider = RemoteSGLangDiffusionProvider(
            BASE, allowed_hosts=[HOST], api_key=TOKEN,
            opener=lambda request, timeout: FakeResponse(b'{"data":[{"b64_json":"!"}]}')
        )
        with self.assertRaises(ValueError):
            provider.retrieve_video("../secret")
        with self.assertRaises(InvalidRemoteResponse):
            provider.generate_image("prompt", "model")

    def test_remote_response_size_is_bounded(self):
        provider = RemoteSGLangDiffusionProvider(
            BASE, allowed_hosts=[HOST], api_key=TOKEN, max_response_bytes=1048576,
            opener=lambda request, timeout: FakeResponse(b"x" * 1048577)
        )
        health = provider.health()
        self.assertFalse(health["available"])
        self.assertIn("byte limit", health["error"])

    def test_redirects_are_rejected_and_error_does_not_leak_token(self):
        def redirect(request, timeout):
            raise HTTPError(request.full_url, 302, "redirect", {"Location":"https://attacker.invalid/"}, None)
        provider = RemoteSGLangDiffusionProvider(BASE, allowed_hosts=[HOST], api_key=TOKEN, opener=redirect)
        with self.assertRaises(RemoteInferenceError) as caught:
            provider.generate_image("prompt", "model")
        self.assertNotIn(TOKEN, str(caught.exception))

    def test_bad_video_task_and_empty_prompt_are_rejected_before_network(self):
        provider = RemoteSGLangDiffusionProvider(BASE, allowed_hosts=[HOST], api_key=TOKEN,
                                                  opener=lambda *args, **kwargs: self.fail("network called"))
        with self.assertRaises(ValueError):
            provider.create_video("prompt", "model", task_type="unknown")
        with self.assertRaises(ValueError):
            provider.generate_image("", "model")

if __name__ == "__main__":
    unittest.main()
