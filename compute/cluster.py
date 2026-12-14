"""Local-first, deterministic and resource-bounded compute fabric.

This module is a scheduler/control plane only. It never starts processes, runs
shell commands, contacts cloud services, or grants a worker capabilities.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import heapq
import re
from typing import Dict, Iterable, Optional


_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$")


def _identifier(value: str, field_name: str) -> str:
    if not isinstance(value, str) or not _ID.fullmatch(value):
        raise ValueError(f"{field_name}_invalid")
    return value


@dataclass(frozen=True)
class Resources:
    cpu_millicores: int = 100
    memory_mib: int = 128
    gpu_slots: int = 0
    energy_mwh: int = 0

    def __post_init__(self) -> None:
        for name in ("cpu_millicores", "memory_mib", "gpu_slots", "energy_mwh"):
            value = getattr(self, name)
            if not isinstance(value, int) or isinstance(value, bool) or value < 0:
                raise ValueError(f"{name}_must_be_nonnegative_integer")
        if self.cpu_millicores == 0 or self.memory_mib == 0:
            raise ValueError("cpu_and_memory_requests_must_be_positive")


@dataclass
class Worker:
    worker_id: str
    capacity: Resources
    energy_budget_mwh: int
    energy_used_mwh: int = 0
    active_cpu_millicores: int = 0
    active_memory_mib: int = 0
    active_gpu_slots: int = 0
    online: bool = True
    labels: frozenset[str] = field(default_factory=frozenset)

    def __post_init__(self) -> None:
        _identifier(self.worker_id, "worker_id")
        if not isinstance(self.energy_budget_mwh, int) or isinstance(self.energy_budget_mwh, bool) or self.energy_budget_mwh < 0:
            raise ValueError("energy_budget_invalid")
        self.labels = frozenset(self.labels)


@dataclass(frozen=True)
class Task:
    task_id: str
    payload_digest: str
    resources: Resources = Resources()
    priority: int = 0
    required_labels: frozenset[str] = frozenset()
    parent_id: Optional[str] = None
    depth: int = 0

    def __post_init__(self) -> None:
        _identifier(self.task_id, "task_id")
        if not isinstance(self.payload_digest, str) or not re.fullmatch(r"[a-f0-9]{64}", self.payload_digest):
            raise ValueError("payload_digest_must_be_sha256")
        if not isinstance(self.priority, int) or isinstance(self.priority, bool):
            raise ValueError("priority_invalid")
        if not isinstance(self.depth, int) or isinstance(self.depth, bool) or self.depth < 0:
            raise ValueError("depth_invalid")
        if self.parent_id is not None:
            _identifier(self.parent_id, "parent_id")
        object.__setattr__(self, "required_labels", frozenset(self.required_labels))


class LocalComputeScheduler:
    """Bounded in-memory scheduler; callers own execution and persistence."""

    def __init__(self, *, max_pending: int = 256, max_fractal_depth: int = 4,
                 max_children: int = 16) -> None:
        if not 1 <= max_pending <= 100_000:
            raise ValueError("max_pending_out_of_range")
        if not 0 <= max_fractal_depth <= 16 or not 1 <= max_children <= 256:
            raise ValueError("fractal_limits_out_of_range")
        self.max_pending = max_pending
        self.max_fractal_depth = max_fractal_depth
        self.max_children = max_children
        self.workers: Dict[str, Worker] = {}
        self.pending: list[tuple[int, str, Task]] = []
        self.tasks: Dict[str, dict] = {}
        self._events: Dict[str, str] = {}\n        self._claimed: Dict[str, Task] = {}

    def register_worker(self, worker: Worker) -> None:
        if worker.worker_id in self.workers:
            raise ValueError("worker_already_registered")
        self.workers[worker.worker_id] = worker

    def set_worker_online(self, worker_id: str, online: bool) -> None:
        self.workers[_identifier(worker_id, "worker_id")].online = bool(online)

    def submit(self, task: Task) -> bool:
        prior = self._events.get(task.task_id)
        if prior is not None:
            if prior != task.payload_digest:
                raise ValueError("task_id_reused_with_different_payload")
            return False
        if len(self.pending) >= self.max_pending:
            raise OverflowError("pending_queue_capacity_reached")
        if task.depth > self.max_fractal_depth:
            raise ValueError("fractal_depth_limit_exceeded")
        if task.parent_id is not None and task.parent_id not in self.tasks:
            raise ValueError("parent_task_unknown")
        self._events[task.task_id] = task.payload_digest
        self.tasks[task.task_id] = {"status": "queued", "worker_id": None,
                                    "parent_id": task.parent_id, "children": []}
        heapq.heappush(self.pending, (-task.priority, task.task_id, task))
        return True

    def spawn_children(self, parent_id: str, children: Iterable[Task]) -> int:
        parent_id = _identifier(parent_id, "parent_id")
        if parent_id not in self.tasks:
            raise KeyError(parent_id)
        items = list(children)
        if len(items) > self.max_children:
            raise ValueError("fractal_fanout_limit_exceeded")
        parent = self.tasks[parent_id]
        if parent["children"]:
            raise ValueError("children_already_spawned")
        for child in items:
            if child.parent_id != parent_id or child.depth != self._task_depth(parent_id) + 1:
                raise ValueError("child_lineage_invalid")
            if child.depth > self.max_fractal_depth:
                raise ValueError("fractal_depth_limit_exceeded")
        # Validate the whole batch before mutating state.
        if len(self.pending) + len(items) > self.max_pending:
            raise OverflowError("pending_queue_capacity_reached")
        for child in items:
            self.submit(child)
            parent["children"].append(child.task_id)
        return len(items)

    def _task_depth(self, task_id: str) -> int:
        depth = 0
        current = self.tasks[task_id]
        while current["parent_id"] is not None:
            depth += 1
            current = self.tasks[current["parent_id"]]
        return depth

    def _fits(self, worker: Worker, task: Task) -> bool:
        r, c = task.resources, worker.capacity
        return (worker.online and task.required_labels.issubset(worker.labels)
                and worker.active_cpu_millicores + r.cpu_millicores <= c.cpu_millicores
                and worker.active_memory_mib + r.memory_mib <= c.memory_mib
                and worker.active_gpu_slots + r.gpu_slots <= c.gpu_slots
                and worker.energy_used_mwh + r.energy_mwh <= worker.energy_budget_mwh)

    def claim(self) -> Optional[dict]:
        """Assign highest-priority feasible task; ties use task_id then worker_id."""
        if not self.pending:
            return None
        ordered = sorted(self.pending)
        for _, task_id, task in ordered:
            candidates = [w for w in self.workers.values() if self._fits(w, task)]
            if not candidates:
                continue
            worker = min(candidates, key=lambda w: (
                w.active_cpu_millicores / w.capacity.cpu_millicores,
                w.active_memory_mib / w.capacity.memory_mib, w.worker_id))
            self.pending.remove((-task.priority, task.task_id, task))
            heapq.heapify(self.pending)
            r = task.resources
            worker.active_cpu_millicores += r.cpu_millicores
            worker.active_memory_mib += r.memory_mib
            worker.active_gpu_slots += r.gpu_slots
            worker.energy_used_mwh += r.energy_mwh  # reserve before execution
            self.tasks[task_id].update(status="leased", worker_id=worker.worker_id)
            self._claimed[task_id] = task
            return {"task_id": task_id, "worker_id": worker.worker_id,
                    "reserved_energy_mwh": r.energy_mwh}
        return None

    def complete(self, task_id: str, *, actual_energy_mwh: int, success: bool = True) -> dict:
        task_id = _identifier(task_id, "task_id")
        record = self.tasks[task_id]
        if record["status"] != "leased":
            raise ValueError("task_not_leased")
        if not isinstance(actual_energy_mwh, int) or isinstance(actual_energy_mwh, bool) or actual_energy_mwh < 0:
            raise ValueError("actual_energy_invalid")
        worker = self.workers[record["worker_id"]]
        # Actual energy may exceed estimate, but never silently exceed budget.
        reserved = self._find_reserved(task_id)
        if worker.energy_used_mwh - reserved + actual_energy_mwh > worker.energy_budget_mwh:
            raise ValueError("actual_energy_exceeds_worker_budget")
        task = self._task_object(task_id)
        worker.active_cpu_millicores -= task.resources.cpu_millicores
        worker.active_memory_mib -= task.resources.memory_mib
        worker.active_gpu_slots -= task.resources.gpu_slots
        worker.energy_used_mwh += actual_energy_mwh - reserved
        record["status"] = "completed" if success else "failed"
        record["actual_energy_mwh"] = actual_energy_mwh
        return dict(record)

    def _find_reserved(self, task_id: str) -> int:
        return self._task_object(task_id).resources.energy_mwh

    def _task_object(self, task_id: str) -> Task:
        for _, _, task in self.pending:
            if task.task_id == task_id:
                return task
        # Claimed task objects are retained separately by task index.
        return self._claimed[task_id]

    @property
    def _claimed(self) -> Dict[str, Task]:
        if not hasattr(self, "__claimed"):
            self.__claimed = {}
        return self.__claimed

    def snapshot(self) -> dict:
        return {
            "workers": [{"worker_id": w.worker_id, "online": w.online,
                         "energy_budget_mwh": w.energy_budget_mwh,
                         "energy_used_mwh": w.energy_used_mwh,
                         "active_cpu_millicores": w.active_cpu_millicores,
                         "active_memory_mib": w.active_memory_mib,
                         "active_gpu_slots": w.active_gpu_slots}
                        for w in sorted(self.workers.values(), key=lambda x: x.worker_id)],
            "pending": len(self.pending),
            "tasks": {k: dict(v) for k, v in sorted(self.tasks.items())}
        }    def snapshot(self) -> dict:
        return {
            "workers": [{"worker_id": w.worker_id, "online": w.online,
                         "energy_budget_mwh": w.energy_budget_mwh,
                         "energy_used_mwh": w.energy_used_mwh,
                         "active_cpu_millicores": w.active_cpu_millicores,
                         "active_memory_mib": w.active_memory_mib,
                         "active_gpu_slots": w.active_gpu_slots}
                        for w in sorted(self.workers.values(), key=lambda x: x.worker_id)],
            "pending": len(self.pending),
            "tasks": {k: dict(v) for k, v in sorted(self.tasks.items())}
        }
