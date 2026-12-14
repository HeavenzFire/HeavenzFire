"""Metasearch adapters are opt-in because queries leave the local device."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Protocol


class AdapterConsentRequired(PermissionError):
    pass


@dataclass(frozen=True, slots=True)
class AdapterResult:
    title: str
    url: str
    snippet: str
    provider: str


class MetasearchAdapter(Protocol):
    name: str
    privacy_notice: str

    def search(self, query: str, limit: int = 10) -> list[AdapterResult]: ...


@dataclass(frozen=True, slots=True)
class _Registration:
    adapter: MetasearchAdapter
    enabled_by_user: bool


class AdapterRegistry:
    """No provider is callable until the user explicitly enables it."""

    def __init__(self) -> None:
        self._items: dict[str, _Registration] = {}

    def register(self, adapter: MetasearchAdapter) -> None:
        name = adapter.name.strip().lower()
        if not name or name in self._items:
            raise ValueError("Adapter name must be unique and non-empty")
        if not adapter.privacy_notice.strip():
            raise ValueError("Every adapter must disclose its query-handling policy")
        self._items[name] = _Registration(adapter, False)

    def enable(self, name: str, *, user_consented: bool) -> None:
        key = name.strip().lower()
        if key not in self._items:
            raise KeyError(key)
        if not user_consented:
            raise AdapterConsentRequired("Explicit user consent is required")
        item = self._items[key]
        self._items[key] = _Registration(item.adapter, True)

    def search(self, name: str, query: str, limit: int = 10) -> list[AdapterResult]:
        key = name.strip().lower()
        if key not in self._items:
            raise KeyError(key)
        item = self._items[key]
        if not item.enabled_by_user:
            raise AdapterConsentRequired(
                f"Adapter '{key}' is disabled. Query egress notice: {item.adapter.privacy_notice}"
            )
        if not query.strip():
            return []
        if not 1 <= limit <= 50:
            raise ValueError("limit must be between 1 and 50")
        return item.adapter.search(query, limit)
