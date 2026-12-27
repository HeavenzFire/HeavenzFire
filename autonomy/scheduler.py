"""Deterministic, bounded, event-driven in-memory task queue."""
from __future__ import annotations

from dataclasses import dataclass
import heapq
from typing import Dict, List, Optional, Tuple


@dataclass(frozen=True)
class Task:
    task_id: str
    event_key: str
    priority: int
    payload_digest: str

    def __post_init__(self) -> None:
        if not self.task_id or not self.event_key or not self.payload_digest:
            raise ValueError("task_id, event_key, and payload_digest are required")


class BoundedEventQueue:
    """A bounded priority queue with deterministic tie-breaking and deduplication.

    Producers enqueue only on events; consumers call claim() when capacity exists.
    There is no polling loop, background thread, or implicit task execution.
    """

    def __init__(self, max_pending: int) -> None:
        if isinstance(max_pending, bool) or not isinstance(max_pending, int):
            raise ValueError("max_pending must be an integer")
        if max_pending < 1:
            raise ValueError("max_pending must be at least 1")
        self.max_pending = max_pending
        self._heap: List[Tuple[int, str, Task]] = []
        self._seen: Dict[str, str] = {}

    def enqueue(self, task: Task) -> bool:
        """Return False for duplicate event keys; raise when the queue is full."""
        previous = self._seen.get(task.event_key)
        if previous is not None:
            if previous != task.payload_digest:
                raise ValueError("event_key_reused_with_different_payload")
            return False
        if len(self._heap) >= self.max_pending:
            raise OverflowError("pending_queue_capacity_reached")
        self._seen[task.event_key] = task.payload_digest
        heapq.heappush(self._heap, (-task.priority, task.task_id, task))
        return True

    def claim(self) -> Optional[Task]:
        """Claim one task; equal priorities are ordered by task_id."""
        if not self._heap:
            return None
        return heapq.heappop(self._heap)[2]

    def __len__(self) -> int:
        return len(self._heap)
