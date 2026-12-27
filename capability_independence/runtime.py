"""Measured loopback runtime discovery for local-first capability routing.

Only explicit loopback HTTP endpoints are accepted. This module never reads
credentials, follows redirects, contacts cloud providers, or assumes that a
configured service is available.
"""
from __future__ import annotations

import json
import time
from dataclasses import dataclass
from typing import Any, Iterable
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from .models import ModelBackend

_ALLOWED_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
_MAX_RESPONSE_BYTES = 65_536


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req: Request, fp: Any, code: int,
                         msg: str, headers: Any, newurl: str) -> None:
        return None


@dataclass(frozen=True)
class RuntimeEndpoint:
    name: str
    url: str
    capabilities: frozenset[str] = frozenset()


def _validate_loopback_url(url: str) -> None:
    parsed = urlsplit(url)
    if parsed.scheme != "http" or parsed.hostname not in _ALLOWED_HOSTS:
        raise ValueError("only_plain_http_loopback_endpoints_are_allowed")
    if parsed.username or parsed.password or parsed.fragment:
        raise ValueError("endpoint_credentials_and_fragments_are_not_allowed")
    if not parsed.port:
        raise ValueError("endpoint_port_is_required")


def probe_loopback(url: str, timeout_seconds: float = 1.0) -> dict[str, Any]:
    """Perform a bounded GET against a loopback endpoint and report evidence."""
    _validate_loopback_url(url)
    timeout = max(0.1, min(float(timeout_seconds), 3.0))
    request = Request(url, headers={"Accept": "application/json"}, method="GET")
    opener = build_opener(ProxyHandler({}), _NoRedirect())
    started = time.monotonic()
    try:
        with opener.open(request, timeout=timeout) as response:
            status = int(response.status)
            raw = response.read(_MAX_RESPONSE_BYTES + 1)
        if len(raw) > _MAX_RESPONSE_BYTES:
            return {"url": url, "available": False, "status": status,
                    "error": "response_exceeds_64k_limit",
                    "latency_ms": round((time.monotonic() - started) * 1000, 2)}
        try:
            payload = json.loads(raw.decode("utf-8")) if raw else None
        except (UnicodeDecodeError, json.JSONDecodeError):
            payload = None
        return {"url": url, "available": 200 <= status < 300,
                "status": status, "data": payload,
                "latency_ms": round((time.monotonic() - started) * 1000, 2)}
    except HTTPError as exc:
        return {"url": url, "available": False, "status": exc.code,
                "error": "http_error",
                "latency_ms": round((time.monotonic() - started) * 1000, 2)}
    except (OSError, URLError, TimeoutError) as exc:
        return {"url": url, "available": False, "status": None,
                "error": type(exc).__name__,
                "latency_ms": round((time.monotonic() - started) * 1000, 2)}


def runtime_snapshot(endpoints: Iterable[RuntimeEndpoint],
                     timeout_seconds: float = 1.0) -> dict[str, Any]:
    """Return measured endpoint states; endpoint definitions are not evidence."""
    services = []
    for endpoint in sorted(endpoints, key=lambda item: item.name):
        result = probe_loopback(endpoint.url, timeout_seconds)
        services.append({
            "name": endpoint.name,
            "capabilities": sorted(endpoint.capabilities),
            **result,
        })
    return {
        "services": services,
        "healthy_count": sum(item["available"] for item in services),
        "unavailable_count": sum(not item["available"] for item in services),
    }


def discover_local_backends(
    ollama_tags_url: str = "http://127.0.0.1:11434/api/tags",
    llamacpp_models_url: str = "http://127.0.0.1:11801/v1/models",
    timeout_seconds: float = 1.0,
) -> tuple[ModelBackend, ...]:
    """Build router candidates only from live local inventories and model IDs."""
    ollama = probe_loopback(ollama_tags_url, timeout_seconds)
    llamacpp = probe_loopback(llamacpp_models_url, timeout_seconds)
    backends: list[ModelBackend] = []

    if ollama["available"] and isinstance(ollama.get("data"), dict):
        parsed = urlsplit(ollama_tags_url)
        chat_url = urlunsplit((parsed.scheme, parsed.netloc, "/api/chat", "", ""))
        models = ollama["data"].get("models", [])
        if isinstance(models, list):
            for item in models:
                name = item.get("name") if isinstance(item, dict) else None
                if isinstance(name, str) and name.strip():
                    backends.append(ModelBackend(
                        name=f"ollama/{name}", endpoint=chat_url,
                        capabilities=frozenset({"chat", "text"}),
                        available=True, local=True,
                    ))

    if llamacpp["available"] and isinstance(llamacpp.get("data"), dict):
        parsed = urlsplit(llamacpp_models_url)
        chat_url = urlunsplit((parsed.scheme, parsed.netloc,
                               "/v1/chat/completions", "", ""))
        models = llamacpp["data"].get("data", [])
        if isinstance(models, list):
            for item in models:
                name = item.get("id") if isinstance(item, dict) else None
                if isinstance(name, str) and name.strip():
                    backends.append(ModelBackend(
                        name=f"llamacpp/{name}", endpoint=chat_url,
                        capabilities=frozenset({"chat", "text"}),
                        available=True, local=True,
                    ))

    return tuple(sorted(backends, key=lambda item: item.name))
