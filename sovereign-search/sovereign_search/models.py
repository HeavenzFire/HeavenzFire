"""Typed records and provenance primitives."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha256
from urllib.parse import urlsplit, urlunsplit


def canonicalize_url(value: str) -> str:
    """Normalize a web URL without discarding path/query semantics."""
    parts = urlsplit(value.strip())
    scheme = parts.scheme.lower()
    if scheme not in {"http", "https"}:
        raise ValueError("Only http and https URLs are indexable")
    if not parts.hostname or parts.username or parts.password:
        raise ValueError("URL must have a host and must not contain credentials")
    host = parts.hostname.encode("idna").decode("ascii").lower()
    port = parts.port
    netloc = host if port is None or (scheme, port) in {("http", 80), ("https", 443)} else f"{host}:{port}"
    path = parts.path or "/"
    return urlunsplit((scheme, netloc, path, parts.query, ""))


@dataclass(frozen=True, slots=True)
class SearchDocument:
    url: str
    title: str
    text: str
    source: str = "local-crawl"
    retrieved_at: str = ""

    def __post_init__(self) -> None:
        object.__setattr__(self, "url", canonicalize_url(self.url))
        if not self.title.strip():
            raise ValueError("Document title cannot be empty")
        if not self.text.strip():
            raise ValueError("Document text cannot be empty")
        if not self.source.strip():
            raise ValueError("Document source cannot be empty")
        if not self.retrieved_at:
            object.__setattr__(self, "retrieved_at", datetime.now(timezone.utc).isoformat())

    @property
    def content_sha256(self) -> str:
        return sha256(self.text.encode("utf-8")).hexdigest()


@dataclass(frozen=True, slots=True)
class SearchHit:
    url: str
    title: str
    snippet: str
    score: float
    source: str
    retrieved_at: str
    content_sha256: str
