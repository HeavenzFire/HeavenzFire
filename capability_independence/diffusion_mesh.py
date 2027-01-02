"""Local-first diffusion provider catalog and OpenAI-compatible image adapter.

This module deliberately separates a discovered engine from a verified live runtime.
Only SGLang Diffusion and stable-diffusion.cpp currently have implemented adapters,
because their documented OpenAI-compatible image endpoints share a known contract.
"""
from __future__ import annotations

import base64
import binascii
import ipaddress
import json
from dataclasses import dataclass
from typing import Callable
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


@dataclass(frozen=True)
class ProviderDescriptor:
    provider_id: str
    repository: str
    license: str
    role: str
    modalities: frozenset[str]
    backends: frozenset[str]
    features: frozenset[str]
    adapter_status: str
    notes: str = ""


# Status describes code in this repository, not upstream project maturity.
PROVIDERS: tuple[ProviderDescriptor, ...] = (
    ProviderDescriptor(
        "sglang-diffusion", "https://github.com/sgl-project/sglang", "Apache-2.0",
        "serving-runtime", frozenset({"image", "video", "audio", "3d", "action"}),
        frozenset({"cuda", "rocm", "intel-xpu", "ascend", "apple-silicon", "moore-threads"}),
        frozenset({"openai-images-api", "openai-video-api", "dynamic-batching", "jit-kernels", "caching", "distributed"}),
        "implemented-image-api",
        "Video/audio paths are model/pipeline-dependent; only image request adapter implemented here.",
    ),
    ProviderDescriptor(
        "stable-diffusion-cpp", "https://github.com/leejet/stable-diffusion.cpp", "MIT",
        "native-runtime", frozenset({"image", "image-edit", "video", "upscale"}),
        frozenset({"cuda", "vulkan", "metal", "sycl", "opencl", "cpu"}),
        frozenset({"ggml", "gguf", "quantization", "low-vram", "openai-images-api", "native-async-api"}),
        "implemented-image-api",
        "Native async/video APIs are catalogued but not yet adapted by this module.",
    ),
    ProviderDescriptor(
        "fastvideo", "https://github.com/hao-ai-lab/FastVideo", "Apache-2.0",
        "video-runtime", frozenset({"video", "audio-video"}),
        frozenset({"cuda"}),
        frozenset({"quantization", "distillation", "sequence-parallelism", "multi-node", "serving"}),
        "catalog-only",
        "OpenAI-compatible serving is advertised; exact endpoint contract not integrated here.",
    ),
    ProviderDescriptor(
        "lightx2v", "https://github.com/ModelTC/LightX2V", "Apache-2.0",
        "optimization-runtime", frozenset({"image", "video", "audio-video"}),
        frozenset({"cuda"}),
        frozenset({"int8", "fp8", "nvfp4", "attention", "teacache", "magcache", "offload", "parallelism"}),
        "catalog-only",
        "Backend/model coverage must be validated per supported pipeline.",
    ),
    ProviderDescriptor(
        "diffusers", "https://github.com/huggingface/diffusers", "Apache-2.0",
        "model-library", frozenset({"image", "video", "audio"}),
        frozenset({"cuda", "rocm", "cpu", "apple-silicon"}),
        frozenset({"pipelines", "schedulers", "offload", "compile", "quantization"}),
        "catalog-only",
        "Compatibility/reference layer, not a standalone serving runtime.",
    ),
    ProviderDescriptor(
        "comfyui", "https://github.com/Comfy-Org/ComfyUI", "GPL-3.0",
        "workflow-runtime", frozenset({"image", "video", "audio", "3d"}),
        frozenset({"cuda", "rocm", "intel", "apple-silicon", "cpu"}),
        frozenset({"graph-execution", "model-offload", "caching", "quantized-models"}),
        "catalog-only",
        "GPL-3.0 requires a separate distribution review before code reuse.",
    ),
    ProviderDescriptor(
        "mmh3", "https://github.com/mmh3-org/mmh3", "MIT",
        "native-specialist-runtime", frozenset({"image", "video", "audio-video"}),
        frozenset({"cuda", "metal"}),
        frozenset({"rust", "quantization", "distributed", "few-step"}),
        "catalog-only",
        "Early-stage and model-specific; do not treat as a general runtime.",
    ),
    ProviderDescriptor(
        "stable-audio-tools", "https://github.com/Stability-AI/stable-audio-tools", "UNVERIFIED",
        "audio-model-library", frozenset({"audio"}),
        frozenset({"cuda", "cpu"}),
        frozenset({"diffusion-audio", "conditioning", "audio-autoencoder"}),
        "disabled-license-review",
        "Exact current source and checkpoint licensing must be reviewed before adoption.",
    ),
    ProviderDescriptor(
        "nunchaku", "https://github.com/nunchaku-ai/nunchaku", "Apache-2.0",
        "optimization-library", frozenset({"image"}),
        frozenset({"cuda"}),
        frozenset({"svdquant", "int4", "low-rank-outliers"}),
        "catalog-only",
        "Optimization dependency, not a standalone runtime; model/GPU compatibility is specific.",
    ),
    ProviderDescriptor(
        "sageattention", "https://github.com/thu-ml/SageAttention", "Apache-2.0",
        "kernel-library", frozenset({"image", "video"}),
        frozenset({"cuda"}),
        frozenset({"quantized-attention", "fused-kernels"}),
        "catalog-only",
        "Kernel integration is model, architecture and GPU dependent.",
    ),
)


class DiffusionError(RuntimeError):
    """Base error for local diffusion adapter failures."""


class LocalEndpointRequired(DiffusionError):
    """Raised when a configured endpoint is not loopback HTTP."""


class InvalidGenerationResponse(DiffusionError):
    """Raised when the provider response does not match the expected schema."""


def _validate_loopback_base_url(base_url: str) -> str:
    parsed = urlsplit(base_url)
    if parsed.scheme != "http" or not parsed.hostname or parsed.username or parsed.password:
        raise LocalEndpointRequired("only unauthenticated loopback http endpoints are allowed")
    if parsed.query or parsed.fragment:
        raise LocalEndpointRequired("endpoint query strings and fragments are not allowed")
    host = parsed.hostname.lower()
    is_loopback = host == "localhost"
    if not is_loopback:
        try:
            is_loopback = ipaddress.ip_address(host).is_loopback
        except ValueError:
            is_loopback = False
    if not is_loopback:
        raise LocalEndpointRequired("diffusion endpoint must resolve to a loopback host")
    return base_url.rstrip("/")


@dataclass(frozen=True)
class ImageGenerationResult:
    provider_id: str
    model: str
    images: tuple[bytes, ...]


class OpenAICompatibleLocalImageProvider:
    """Small stdlib-only client for documented local /v1/images/generations APIs."""

    def __init__(
        self,
        provider_id: str,
        base_url: str = "http://127.0.0.1:30000/v1",
        timeout_seconds: float = 180.0,
        opener: Callable = urlopen,
    ) -> None:
        if provider_id not in {"sglang-diffusion", "stable-diffusion-cpp"}:
            raise ValueError("provider has no verified OpenAI-compatible image adapter")
        if timeout_seconds <= 0:
            raise ValueError("timeout_seconds must be positive")
        self.provider_id = provider_id
        self.base_url = _validate_loopback_base_url(base_url)
        self.timeout_seconds = timeout_seconds
        self._opener = opener

    def health(self) -> dict:
        request = Request(self.base_url + "/models", headers={"Accept": "application/json"})
        try:
            with self._opener(request, timeout=min(self.timeout_seconds, 10.0)) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except (HTTPError, URLError, TimeoutError, OSError, ValueError) as exc:
            return {"available": False, "provider_id": self.provider_id, "error": type(exc).__name__}
        models = payload.get("data") if isinstance(payload, dict) else None
        return {
            "available": isinstance(models, list),
            "provider_id": self.provider_id,
            "model_count": len(models) if isinstance(models, list) else 0,
        }

    def generate(
        self,
        prompt: str,
        model: str,
        *,
        size: str = "512x512",
        n: int = 1,
        quality: str | None = None,
    ) -> ImageGenerationResult:
        if not isinstance(prompt, str) or not prompt.strip():
            raise ValueError("prompt must be a non-empty string")
        if not isinstance(model, str) or not model.strip():
            raise ValueError("model must be a non-empty string")
        if not isinstance(size, str) or not __import__("re").fullmatch(r"[1-9][0-9]{1,3}x[1-9][0-9]{1,3}", size):
            raise ValueError("size must be WIDTHxHEIGHT with positive dimensions")
        if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= 4:
            raise ValueError("n must be an integer from 1 to 4")
        if quality is not None and quality not in {"exact", "lossless", "high"}:
            raise ValueError("quality must be exact, lossless, or high")
        if self.provider_id == "stable-diffusion-cpp" and quality is not None:
            raise ValueError("quality extension is documented for SGLang only")

        body_data = {
            "model": model,
            "prompt": prompt,
            "size": size,
            "n": n,
            "response_format": "b64_json",
        }
        if self.provider_id == "sglang-diffusion":
            body_data["task_type"] = "t2i"
            body_data["quality"] = quality or "lossless"
        body = json.dumps(body_data).encode("utf-8")
        request = Request(
            self.base_url + "/images/generations",
            data=body,
            headers={"Content-Type": "application/json", "Accept": "application/json"},
            method="POST",
        )
        try:
            with self._opener(request, timeout=self.timeout_seconds) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except (HTTPError, URLError, TimeoutError, OSError, ValueError) as exc:
            raise DiffusionError(f"local diffusion request failed: {type(exc).__name__}") from exc

        data = payload.get("data") if isinstance(payload, dict) else None
        if not isinstance(data, list) or len(data) != n:
            raise InvalidGenerationResponse("provider did not return the requested number of images")
        images: list[bytes] = []
        for item in data:
            encoded = item.get("b64_json") if isinstance(item, dict) else None
            if not isinstance(encoded, str):
                raise InvalidGenerationResponse("provider response is missing b64_json image data")
            try:
                images.append(base64.b64decode(encoded, validate=True))
            except (binascii.Error, ValueError) as exc:
                raise InvalidGenerationResponse("provider returned invalid base64 image data") from exc
        return ImageGenerationResult(self.provider_id, model, tuple(images))


def provider_catalog() -> tuple[ProviderDescriptor, ...]:
    """Return the static acquisition catalog; no provider is implied to be running."""
    return PROVIDERS


def implemented_image_providers() -> tuple[str, ...]:
    return tuple(p.provider_id for p in PROVIDERS if p.adapter_status == "implemented-image-api")
