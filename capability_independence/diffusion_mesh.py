"""Local-first diffusion provider catalog and loopback-only runtime adapters.

The module separates discovered engines from verified live runtimes. It includes
image adapters for SGLang/stable-diffusion.cpp, video-job adapters for SGLang/FastVideo,
a task API adapter for LightX2V, and a workflow API adapter for ComfyUI.
"""
from __future__ import annotations

import base64
import binascii
import ipaddress
import json
import re
import uuid
from dataclasses import dataclass
from typing import Callable
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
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
        "implemented-image-video-api",
        "Audio/3D/action paths are model/pipeline-dependent; image and video request adapters are implemented here.",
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
        frozenset({"cuda", "apple-silicon-mlx"}),
        frozenset({"openai-video-api", "quantization", "distillation", "sequence-parallelism", "multi-node", "serving"}),
        "implemented-video-job-api",
        "Local OpenAI video-job adapter; GPU execution remains unverified.",
    ),
    ProviderDescriptor(
        "lightx2v", "https://github.com/ModelTC/LightX2V", "Apache-2.0",
        "image-video-runtime", frozenset({"image", "video", "audio-video"}),
        frozenset({"cuda"}),
        frozenset({"int8", "fp8", "nvfp4", "attention", "teacache", "magcache", "offload", "parallelism"}),
        "implemented-task-api",
        "Local image/video task adapter; model/task schemas remain model-specific.",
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
        "implemented-workflow-api",
        "Local workflow HTTP adapter; no ComfyUI code is copied; GPL review applies if source is later reused.",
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
        if not isinstance(size, str) or not re.fullmatch(r"[1-9][0-9]{1,3}x[1-9][0-9]{1,3}", size):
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
    return tuple(p.provider_id for p in PROVIDERS if p.adapter_status in {"implemented-image-api", "implemented-image-video-api"})


def implemented_video_providers() -> tuple[str, ...]:
    return tuple(p.provider_id for p in PROVIDERS if p.adapter_status in {"implemented-video-job-api", "implemented-image-video-api"})


def implemented_task_providers() -> tuple[str, ...]:
    return tuple(p.provider_id for p in PROVIDERS if p.adapter_status == "implemented-task-api")


def implemented_workflow_providers() -> tuple[str, ...]:
    return tuple(p.provider_id for p in PROVIDERS if p.adapter_status == "implemented-workflow-api")


def _json_request(opener: Callable, url: str, *, method: str = "GET", payload: dict | None = None, timeout: float = 60.0) -> dict:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    headers = {"Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    request = Request(url, data=data, headers=headers, method=method)
    try:
        with opener(request, timeout=timeout) as response:
            result = json.loads(response.read().decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, OSError, ValueError) as exc:
        raise DiffusionError(f"local diffusion request failed: {type(exc).__name__}") from exc
    if not isinstance(result, dict):
        raise InvalidGenerationResponse("provider returned a non-object JSON response")
    return result


def _safe_job_id(value: str) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9._-]{1,128}", value):
        raise ValueError("job ID contains unsupported characters")
    return value


class OpenAIVideoJobProvider:
    """Local OpenAI-compatible video job client for SGLang Diffusion and FastVideo."""

    def __init__(self, provider_id: str, base_url: str = "http://127.0.0.1:8000/v1",
                 timeout_seconds: float = 60.0, opener: Callable = urlopen) -> None:
        if provider_id not in {"sglang-diffusion", "fastvideo"}:
            raise ValueError("provider has no verified OpenAI-compatible video-job adapter")
        if timeout_seconds <= 0:
            raise ValueError("timeout_seconds must be positive")
        self.provider_id = provider_id
        self.base_url = _validate_loopback_base_url(base_url)
        self.timeout_seconds = timeout_seconds
        self._opener = opener

    def health(self) -> dict:
        health_url = self.base_url.rsplit("/v1", 1)[0] + "/health" if self.provider_id == "fastvideo" else self.base_url + "/models"
        try:
            result = _json_request(self._opener, health_url, timeout=min(self.timeout_seconds, 10.0))
        except DiffusionError as exc:
            return {"available": False, "provider_id": self.provider_id, "error": str(exc)}
        available = result.get("status") == "ok" if self.provider_id == "fastvideo" else isinstance(result.get("data"), list)
        return {"available": available, "provider_id": self.provider_id}

    def create_video(self, prompt: str, model: str, *, task_type: str = "t2v") -> dict:
        if not isinstance(prompt, str) or not prompt.strip() or not isinstance(model, str) or not model.strip():
            raise ValueError("prompt and model must be non-empty strings")
        payload = {"model": model, "prompt": prompt}
        if self.provider_id == "sglang-diffusion":
            if task_type not in {"t2v", "i2v", "v2v", "f2v"}:
                raise ValueError("unsupported SGLang video task_type")
            payload["task_type"] = task_type
        result = _json_request(
            self._opener, self.base_url + "/videos", method="POST",
            payload=payload, timeout=self.timeout_seconds,
        )
        if not isinstance(result.get("id"), str):
            raise InvalidGenerationResponse("video job response is missing id")
        return result

    def retrieve_video(self, job_id: str) -> dict:
        safe_id = _safe_job_id(job_id)
        return _json_request(self._opener, self.base_url + "/videos/" + quote(safe_id, safe=""),
                             timeout=self.timeout_seconds)

    def download_video(self, job_id: str) -> bytes:
        safe_id = _safe_job_id(job_id)
        request = Request(self.base_url + "/videos/" + quote(safe_id, safe="") + "/content")
        try:
            with self._opener(request, timeout=self.timeout_seconds) as response:
                return response.read()
        except (HTTPError, URLError, TimeoutError, OSError) as exc:
            raise DiffusionError(f"local video download failed: {type(exc).__name__}") from exc


class LightX2VLocalProvider:
    """Local task API client for LightX2V image/video servers."""

    def __init__(self, base_url: str = "http://127.0.0.1:8000",
                 timeout_seconds: float = 60.0, opener: Callable = urlopen) -> None:
        if timeout_seconds <= 0:
            raise ValueError("timeout_seconds must be positive")
        self.base_url = _validate_loopback_base_url(base_url)
        self.timeout_seconds = timeout_seconds
        self._opener = opener

    def health(self) -> dict:
        try:
            result = _json_request(self._opener, self.base_url + "/v1/service/status",
                                   timeout=min(self.timeout_seconds, 10.0))
            return {"available": True, "service": result}
        except DiffusionError as exc:
            return {"available": False, "error": str(exc)}

    def create_task(self, kind: str, task: str, prompt: str, *, seed: int = 42,
                    num_frames: int | None = None, size: tuple[int, int] | None = None) -> dict:
        if kind not in {"image", "video"}:
            raise ValueError("kind must be image or video")
        if not isinstance(task, str) or not re.fullmatch(r"[a-z][a-z0-9_]{1,15}", task):
            raise ValueError("task must be a lowercase task identifier")
        if not isinstance(prompt, str) or not prompt.strip():
            raise ValueError("prompt must be non-empty")
        if not isinstance(seed, int) or isinstance(seed, bool) or seed < 0:
            raise ValueError("seed must be a non-negative integer")
        payload = {"task": task, "prompt": prompt, "seed": seed}
        if num_frames is not None:
            if not isinstance(num_frames, int) or isinstance(num_frames, bool) or not 1 <= num_frames <= 2048:
                raise ValueError("num_frames must be between 1 and 2048")
            payload["num_frames"] = num_frames
        if size is not None:
            if (not isinstance(size, tuple) or len(size) != 2
                    or any(not isinstance(v, int) or isinstance(v, bool) or not 1 <= v <= 8192 for v in size)):
                raise ValueError("size must be a (height, width) tuple of positive integers")
            payload["size"] = list(size)
        result = _json_request(
            self._opener, self.base_url + f"/v1/tasks/{kind}/",
            method="POST", payload=payload, timeout=self.timeout_seconds,
        )
        if not isinstance(result.get("task_id"), str):
            raise InvalidGenerationResponse("LightX2V task response is missing task_id")
        return result

    def task_status(self, task_id: str) -> dict:
        safe_id = _safe_job_id(task_id)
        return _json_request(self._opener, self.base_url + f"/v1/tasks/{quote(safe_id, safe='')}/status",
                             timeout=self.timeout_seconds)

    def task_result(self, task_id: str) -> bytes:
        safe_id = _safe_job_id(task_id)
        request = Request(self.base_url + f"/v1/tasks/{quote(safe_id, safe='')}/result")
        try:
            with self._opener(request, timeout=self.timeout_seconds) as response:
                return response.read()
        except (HTTPError, URLError, TimeoutError, OSError) as exc:
            raise DiffusionError(f"LightX2V result download failed: {type(exc).__name__}") from exc


class ComfyUILocalWorkflowProvider:
    """Local ComfyUI workflow submission and history client; accepts caller-owned graphs."""

    def __init__(self, base_url: str = "http://127.0.0.1:8188",
                 timeout_seconds: float = 60.0, opener: Callable = urlopen) -> None:
        if timeout_seconds <= 0:
            raise ValueError("timeout_seconds must be positive")
        self.base_url = _validate_loopback_base_url(base_url)
        self.timeout_seconds = timeout_seconds
        self._opener = opener

    def health(self) -> dict:
        try:
            result = _json_request(self._opener, self.base_url + "/system_stats",
                                   timeout=min(self.timeout_seconds, 10.0))
            return {"available": True, "system": result}
        except DiffusionError as exc:
            return {"available": False, "error": str(exc)}

    def submit_workflow(self, workflow: dict, *, client_id: str | None = None) -> dict:
        if not isinstance(workflow, dict) or not workflow:
            raise ValueError("workflow must be a non-empty object")
        client = client_id or str(uuid.uuid4())
        if not isinstance(client, str) or not re.fullmatch(r"[A-Za-z0-9._-]{1,128}", client):
            raise ValueError("client_id contains unsupported characters")
        result = _json_request(
            self._opener, self.base_url + "/prompt", method="POST",
            payload={"prompt": workflow, "client_id": client, "prompt_id": str(uuid.uuid4())},
            timeout=self.timeout_seconds,
        )
        if not isinstance(result.get("prompt_id"), str):
            raise InvalidGenerationResponse("ComfyUI response is missing prompt_id")
        return result

    def history(self, prompt_id: str) -> dict:
        safe_id = _safe_job_id(prompt_id)
        return _json_request(self._opener, self.base_url + "/history/" + quote(safe_id, safe=""),
                             timeout=self.timeout_seconds)

    def download_output(self, filename: str, *, subfolder: str = "", folder_type: str = "output") -> bytes:
        if not isinstance(filename, str) or not filename or len(filename) > 255 or "/" in filename or chr(92) in filename:
            raise ValueError("filename must be a simple output filename")
        if not isinstance(subfolder, str) or len(subfolder) > 512 or any(part == ".." for part in subfolder.split("/")):
            raise ValueError("subfolder is invalid")
        if folder_type not in {"output", "temp", "input"}:
            raise ValueError("folder_type must be output, temp or input")
        query = urlencode({"filename": filename, "subfolder": subfolder, "type": folder_type})
        request = Request(self.base_url + "/view?" + query)
        try:
            with self._opener(request, timeout=self.timeout_seconds) as response:
                return response.read()
        except (HTTPError, URLError, TimeoutError, OSError) as exc:
            raise DiffusionError(f"ComfyUI output download failed: {type(exc).__name__}") from exc
