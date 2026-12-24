"""Bounded, deterministic text ingestion with content-addressed records."""
from __future__ import annotations

from dataclasses import asdict, dataclass
from hashlib import sha256
from pathlib import Path
import re


@dataclass(frozen=True)
class DocumentRecord:
    source_name: str
    media_type: str
    text: str
    content_sha256: str
    byte_length: int

    def to_dict(self) -> dict[str, object]:
        return asdict(self)


def ingest_text(source_name: str, content: str, max_bytes: int = 2_000_000) -> DocumentRecord:
    if not source_name.strip():
        raise ValueError("source_name is required")
    if not isinstance(content, str):
        raise TypeError("content must be text")
    if max_bytes < 0 or len(content) > max_bytes:
        raise ValueError("document_exceeds_configured_size_limit")
    raw = content.encode("utf-8")
    if len(raw) > max_bytes:
        raise ValueError("document_exceeds_configured_size_limit")
    normalized = content.replace("\r\n", "\n").replace("\r", "\n")
    normalized = "\n".join(line.rstrip() for line in normalized.split("\n")).strip()
    digest = sha256(normalized.encode("utf-8")).hexdigest()
    suffix = Path(source_name).suffix.lower()
    media = {".md": "text/markdown", ".txt": "text/plain", ".csv": "text/csv",
             ".json": "application/json", ".html": "text/html"}.get(suffix, "text/plain")
    return DocumentRecord(source_name, media, normalized, digest, len(raw))
