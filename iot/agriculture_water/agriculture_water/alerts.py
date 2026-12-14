"""Bounded in-memory local alert queue; nothing is transmitted."""

from collections import deque
from dataclasses import dataclass
from typing import Deque, Optional


@dataclass(frozen=True)
class LocalAlert:
    device_id: str
    code: str
    observed_at: int


class LocalAlertQueue:
    def __init__(self, max_items: int = 256) -> None:
        if max_items < 1:
            raise ValueError("max_items must be positive")
        self._capacity = max_items
        self._items: Deque[LocalAlert] = deque()
        self._last_seen: set[tuple[str, str]] = set()

    def push(self, alert: LocalAlert) -> bool:
        key = (alert.device_id, alert.code)
        if key in self._last_seen:
            return False
        if len(self._items) >= self._capacity:
            evicted = self._items.popleft()
            self._last_seen.discard((evicted.device_id, evicted.code))
        self._items.append(alert)
        self._last_seen.add(key)
        return True

    def pop(self) -> Optional[LocalAlert]:
        if not self._items:
            return None
        item = self._items.popleft()
        self._last_seen.discard((item.device_id, item.code))
        return item

    def __len__(self) -> int:
        return len(self._items)
