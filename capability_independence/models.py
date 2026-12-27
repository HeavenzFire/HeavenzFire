"""Deterministic model routing; execution is delegated to installed local adapters."""
from __future__ import annotations

from dataclasses import dataclass
import math
from typing import Iterable


@dataclass(frozen=True)
class ModelBackend:
    name: str
    endpoint: str
    capabilities: frozenset[str]
    cost_per_1k_tokens: float = 0.0
    available: bool = False
    local: bool = True

    def __post_init__(self) -> None:
        if not self.name or not self.endpoint:
            raise ValueError("backend name and endpoint are required")
        if not math.isfinite(self.cost_per_1k_tokens) or self.cost_per_1k_tokens < 0:
            raise ValueError("backend cost must be finite and non-negative")


class ModelRouter:
    """Select the cheapest available capable backend with stable name tie-breaking.

    Availability must be supplied by a health check; this class never assumes a
    configured endpoint is running and never silently falls back to a paid API.
    """

    def __init__(self, backends: Iterable[ModelBackend] = ()) -> None:
        self.backends = tuple(backends)

    def route(self, required: frozenset[str], prefer_local: bool = True) -> ModelBackend:
        candidates = [
            item for item in self.backends
            if item.available and required.issubset(item.capabilities)
            and (item.local or not prefer_local)
        ]
        if not candidates:
            raise LookupError("no_available_backend_matches_required_capabilities")
        return min(candidates, key=lambda item: (item.cost_per_1k_tokens, item.name))
