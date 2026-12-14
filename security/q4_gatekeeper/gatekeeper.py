"""Deterministic, fail-closed URL policy for authorized first-party web origins.

This module makes decisions only; it performs no network requests, DNS lookups,
browser injection, or device configuration. Integrators must enforce the result
at their own browser/request boundary.
"""
from __future__ import annotations

from dataclasses import dataclass
from urllib.parse import urlsplit

TRACKER_HOST_SUFFIXES = (
    "doubleclick.net", "googlesyndication.com", "google-analytics.com",
    "googletagmanager.com", "connect.facebook.net", "facebook.com/tr",
    "analytics.twitter.com", "static.ads-twitter.com", "scorecardresearch.com",
    "quantserve.com", "hotjar.com", "clarity.ms", "segment.io", "segment.com",
    "mixpanel.com", "amplitude.com", "heapanalytics.com", "fullstory.com",
    "mouseflow.com", "newrelic.com", "datadoghq.com",
)
TRACKER_PATH_MARKERS = (
    "/pixel", "/pixels", "/beacon", "/collect", "/track",
    "/tracking", "/analytics", "/telemetry", "/event",
)

@dataclass(frozen=True)
class Decision:
    allowed: bool
    reason: str
    normalized_origin: str | None = None

def _origin(url: str) -> str | None:
    try:
        parts = urlsplit(url)
        scheme = parts.scheme.lower()
        host = (parts.hostname or "").lower().rstrip(".")
        if scheme not in ("http", "https") or not host or parts.username or parts.password:
            return None
        port = parts.port
        default_port = (scheme == "https" and port in (None, 443)) or (
            scheme == "http" and port in (None, 80)
        )
        authority = host if default_port else f"{host}:{port}"
        return f"{scheme}://{authority}"
    except (TypeError, ValueError):
        return None

def _is_tracker(url: str) -> bool:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower().rstrip(".")
    path = parts.path.lower()
    for marker in TRACKER_HOST_SUFFIXES:
        if "/" in marker:
            domain, marker_path = marker.split("/", 1)
            if (host == domain or host.endswith("." + domain)) and "/" + marker_path in path:
                return True
        elif host == marker or host.endswith("." + marker):
            return True
    return any(marker in path for marker in TRACKER_PATH_MARKERS)

def evaluate_request(url: str, first_party_origin: str, allowed_origins=()) -> Decision:
    """Allow first-party or explicitly approved origins; deny everything else.

    Known tracking destinations and pixel/beacon-style paths are denied even
    when their host appears in the allowlist. Use exact origins, not wildcards.
    """
    target = _origin(url)
    first = _origin(first_party_origin)
    approved = {_origin(item) for item in allowed_origins}
    approved.discard(None)
    if target is None or first is None:
        return Decision(False, "invalid-or-unsupported-url")
    if _is_tracker(url):
        return Decision(False, "known-tracker-or-collection-endpoint", target)
    if target == first:
        return Decision(True, "same-origin", target)
    if target in approved:
        return Decision(True, "explicitly-approved-origin", target)
    return Decision(False, "origin-not-explicitly-approved", target)
