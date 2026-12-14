"""Fail-closed crawl admission policy; deliberately does not fetch URLs."""
from __future__ import annotations

from dataclasses import dataclass
from urllib.parse import urlsplit


@dataclass(frozen=True, slots=True)
class CrawlPolicy:
    allowed_hosts: frozenset[str]
    user_agent: str = "HeavenzFireSovereignSearch/0.1 (+local-user-controlled)"
    max_bytes: int = 2_000_000
    min_interval_seconds: float = 2.0
    require_robots_allow: bool = True

    def __post_init__(self) -> None:
        if not self.allowed_hosts:
            raise ValueError("At least one explicitly authorized host is required")
        normalized = frozenset(h.encode("idna").decode("ascii").lower().rstrip(".") for h in self.allowed_hosts)
        object.__setattr__(self, "allowed_hosts", normalized)
        if self.max_bytes <= 0 or self.min_interval_seconds < 0:
            raise ValueError("Invalid crawl resource limits")

    def admit(self, url: str, *, robots_allowed: bool, content_length: int | None = None) -> bool:
        parts = urlsplit(url)
        if parts.scheme.lower() not in {"http", "https"}:
            return False
        if not parts.hostname or parts.username or parts.password:
            return False
        host = parts.hostname.encode("idna").decode("ascii").lower().rstrip(".")
        if host not in self.allowed_hosts:
            return False
        if self.require_robots_allow and not robots_allowed:
            return False
        if content_length is not None and (content_length < 0 or content_length > self.max_bytes):
            return False
        return True
