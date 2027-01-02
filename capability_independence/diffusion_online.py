"""Explicitly enabled HTTPS clients for remotely hosted SGLang Diffusion.

Remote access is opt-in: callers must supply an exact hostname allowlist and a
runtime bearer token. Redirects are rejected to prevent credential forwarding.
No credentials, prompts, or outputs are persisted by this module.
"""
from __future__ import annotations

import base64
import binascii
import json
import math
import os
import re
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import Request, HTTPRedirectHandler, build_opener

class RemoteEndpointRequired(ValueError):
    """Raised when remote HTTPS access is not explicitly allowlisted."""

class RemoteInferenceError(RuntimeError):
    """A remote inference request failed without exposing credentials."""

class InvalidRemoteResponse(RemoteInferenceError):
    """The remote provider returned an invalid response."""

class _RejectRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

_NO_REDIRECT_OPENER = build_opener(_RejectRedirects())

def validate_remote_base_url(base_url: str, allowed_hosts: tuple[str, ...] | list[str]) -> str:
    if not isinstance(allowed_hosts, (tuple, list)) or not allowed_hosts:
        raise RemoteEndpointRequired("an explicit exact-host allowlist is required")
    normalized = set()
    for item in allowed_hosts:
        if not isinstance(item, str) or not item or item.strip() != item:
            raise RemoteEndpointRequired("allowlist entries must be exact hostnames")
        host = item.lower()
        if "*" in host or "/" in host or ":" in host or "@" in host:
            raise RemoteEndpointRequired("wildcards, ports and URL syntax are not allowed in host entries")
        normalized.add(host)
    try:
        parsed = urlsplit(base_url)
        hostname = (parsed.hostname or "").lower()
        port = parsed.port
    except (TypeError, ValueError):
        raise RemoteEndpointRequired("remote endpoint URL is invalid") from None
    path_parts = parsed.path.split("/")
    if (parsed.scheme != "https" or not hostname or parsed.username or parsed.password
            or parsed.query or parsed.fragment or port not in (None, 443)
            or not parsed.path.rstrip("/").endswith("/v1")
            or any(part in {".", ".."} for part in path_parts)
            or chr(92) in parsed.path):
        raise RemoteEndpointRequired("remote provider must use HTTPS on port 443 with a /v1 API path and no embedded credentials, query or fragment")
    if hostname not in normalized:
        raise RemoteEndpointRequired("remote provider hostname is not in the exact allowlist")
    # IP literals are allowed only when explicitly named; hostname matching above
    # remains exact and does not perform wildcard or suffix matching.
    return base_url.rstrip("/")

class RemoteSGLangDiffusionProvider:
    """Authenticated remote SGLang image/video client; no local or hosted fallback."""

    def __init__(self, base_url: str, *, allowed_hosts: tuple[str, ...] | list[str],
                 api_key: str, timeout_seconds: float = 180.0,
                 max_response_bytes: int = 268435456, opener=None) -> None:
        self.base_url = validate_remote_base_url(base_url, allowed_hosts)
        if not isinstance(api_key, str) or not api_key or any(c in api_key for c in "\r\n"):
            raise ValueError("a runtime API bearer token is required")
        if not isinstance(timeout_seconds, (int, float)) or isinstance(timeout_seconds, bool) or not math.isfinite(timeout_seconds) or not 0 < timeout_seconds <= 600:
            raise ValueError("timeout_seconds must be greater than zero and at most 600")
        if not isinstance(max_response_bytes, int) or isinstance(max_response_bytes, bool) or not 1048576 <= max_response_bytes <= 1073741824:
            raise ValueError("max_response_bytes must be between 1 MiB and 1 GiB")
        self._api_key = api_key
        self.timeout_seconds = float(timeout_seconds)
        self.max_response_bytes = max_response_bytes
        self._opener = opener or _NO_REDIRECT_OPENER.open

    def _request(self, path: str, *, method: str = "GET", payload: dict | None = None, binary: bool = False):
        data = None if payload is None else json.dumps(payload).encode("utf-8")
        headers = {"Accept": "application/octet-stream" if binary else "application/json",
                   "Authorization": "Bearer " + self._api_key}
        if data is not None:
            headers["Content-Type"] = "application/json"
        request = Request(self.base_url + path, data=data, headers=headers, method=method)
        try:
            with self._opener(request, timeout=self.timeout_seconds) as response:
                content = response.read(self.max_response_bytes + 1)
        except (HTTPError, URLError, TimeoutError, OSError) as exc:
            # Never include exception text: urllib errors may contain URLs or headers.
            raise RemoteInferenceError("remote diffusion request failed: " + type(exc).__name__) from None
        if len(content) > self.max_response_bytes:
            raise RemoteInferenceError("remote diffusion response exceeded the configured byte limit")
        if len(content) > self.max_response_bytes:
            raise RemoteInferenceError("remote diffusion response exceeded the configured byte limit")
        if binary:
            return content
        try:
            result = json.loads(content.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise InvalidRemoteResponse("remote provider returned invalid JSON") from None
        if not isinstance(result, dict):
            raise InvalidRemoteResponse("remote provider returned a non-object JSON response")
        return result

    def health(self) -> dict:
        try:
            result = self._request("/models")
        except RemoteInferenceError as exc:
            return {"available": False, "provider_id": "sglang-diffusion", "error": str(exc)}
        models = result.get("data")
        return {"available": isinstance(models, list), "provider_id": "sglang-diffusion",
                "model_count": len(models) if isinstance(models, list) else 0}

    def generate_image(self, prompt: str, model: str, *, size: str = "1024x1024",
                       n: int = 1, quality: str = "lossless") -> tuple[bytes, ...]:
        if not isinstance(prompt, str) or not prompt.strip() or not isinstance(model, str) or not model.strip():
            raise ValueError("prompt and model must be non-empty strings")
        if not isinstance(size, str) or not re.fullmatch(r"[1-9][0-9]{1,3}x[1-9][0-9]{1,3}", size):
            raise ValueError("size must be WIDTHxHEIGHT")
        if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= 4:
            raise ValueError("n must be an integer from 1 to 4")
        if quality not in {"exact", "lossless", "high"}:
            raise ValueError("quality must be exact, lossless or high")
        result = self._request("/images/generations", method="POST", payload={
            "model": model, "prompt": prompt, "size": size, "n": n,
            "response_format": "b64_json", "task_type": "t2i", "quality": quality
        })
        data = result.get("data")
        if not isinstance(data, list) or len(data) != n:
            raise InvalidRemoteResponse("remote provider did not return the requested image count")
        images = []
        for item in data:
            encoded = item.get("b64_json") if isinstance(item, dict) else None
            if not isinstance(encoded, str):
                raise InvalidRemoteResponse("remote provider omitted base64 image data")
            try:
                images.append(base64.b64decode(encoded, validate=True))
            except (binascii.Error, ValueError):
                raise InvalidRemoteResponse("remote provider returned invalid base64 image data") from None
        return tuple(images)

    def create_video(self, prompt: str, model: str, *, task_type: str = "t2v") -> dict:
        if not isinstance(prompt, str) or not prompt.strip() or not isinstance(model, str) or not model.strip():
            raise ValueError("prompt and model must be non-empty strings")
        if task_type not in {"t2v", "i2v", "v2v", "f2v"}:
            raise ValueError("unsupported SGLang video task_type")
        result = self._request("/videos", method="POST",
                               payload={"model": model, "prompt": prompt, "task_type": task_type})
        if not isinstance(result.get("id"), str) or not result["id"]:
            raise InvalidRemoteResponse("remote video job response is missing id")
        return result

    @staticmethod
    def _safe_job_id(job_id: str) -> str:
        if not isinstance(job_id, str) or not re.fullmatch(r"[A-Za-z0-9._-]{1,128}", job_id):
            raise ValueError("job ID contains unsupported characters")
        return job_id

    def retrieve_video(self, job_id: str) -> dict:
        return self._request("/videos/" + quote(self._safe_job_id(job_id), safe=""))

    def download_video(self, job_id: str) -> bytes:
        return self._request("/videos/" + quote(self._safe_job_id(job_id), safe="") + "/content",
                             binary=True)


def remote_provider_from_environment() -> RemoteSGLangDiffusionProvider:
    """Build the remote provider only when all three explicit opt-in settings exist."""
    base_url = os.environ.get("HF_DIFFUSION_REMOTE_BASE_URL", "").strip()
    allowed_hosts = tuple(
        item.strip().lower()
        for item in os.environ.get("HF_DIFFUSION_REMOTE_ALLOWED_HOSTS", "").split(",")
        if item.strip()
    )
    api_key = os.environ.get("HF_DIFFUSION_REMOTE_API_KEY", "")
    if not base_url or not allowed_hosts or not api_key:
        raise RemoteEndpointRequired(
            "set HF_DIFFUSION_REMOTE_BASE_URL, HF_DIFFUSION_REMOTE_ALLOWED_HOSTS and "
            "HF_DIFFUSION_REMOTE_API_KEY to explicitly enable remote diffusion"
        )
    return RemoteSGLangDiffusionProvider(
        base_url, allowed_hosts=allowed_hosts, api_key=api_key
    )
