"""Narrow integration contracts; concrete Matter/Thread stacks are deployment plugins."""
from dataclasses import dataclass
from typing import Protocol, Any

@dataclass(frozen=True)
class AdapterEvent:
    device_id: str
    protocol: str
    event_type: str
    payload: dict[str, Any]

class MatterAdapter(Protocol):
    def commission_local(self, setup_code: str, fabric_id: str) -> str: ...
    def read_attribute(self, device_id: str, cluster: int, attribute: int) -> Any: ...

class ThreadBorderRouterAdapter(Protocol):
    def join_authorized_dataset(self, dataset: bytes) -> str: ...
    def local_mesh_status(self) -> dict[str, Any]: ...

class EventBridge(Protocol):
    def publish_local(self, event: AdapterEvent) -> None: ...

class OfflineQueue:
    """Bounded FIFO; overflow is explicit and never silently drops an event."""
    def __init__(self, capacity: int = 1024):
        if capacity < 1:
            raise ValueError("capacity must be positive")
        self.capacity, self._items = capacity, []

    def put(self, event: AdapterEvent):
        if len(self._items) >= self.capacity:
            raise OverflowError("offline queue full; event not silently discarded")
        self._items.append(event)

    def get(self):
        if not self._items:
            raise IndexError("offline queue empty")
        return self._items.pop(0)

    def __len__(self):
        return len(self._items)
