"""Local-first, privacy-preserving search primitives."""

from .models import SearchDocument, SearchHit, canonicalize_url
from .index import LocalIndex
from .adapters import AdapterRegistry, AdapterConsentRequired
from .crawler_policy import CrawlPolicy

__all__ = [
    "SearchDocument",
    "SearchHit",
    "canonicalize_url",
    "LocalIndex",
    "AdapterRegistry",
    "AdapterConsentRequired",
    "CrawlPolicy",
]
