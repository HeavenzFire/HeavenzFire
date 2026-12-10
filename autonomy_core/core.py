"""Small deterministic task runtime with explicit safety boundaries.

This module deliberately does not execute shell commands, access the network,
load plugins, or mutate external systems. Applications must provide narrowly
scoped handlers and enforce OS/container isolation outside this process.
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from enum import Enum, IntEnum
import hashlib
import json
from typing import Any, Callable, Mapping


class Ternary(IntEnum):
    NEGATIVE = -1
    NEUTRAL = 0
    POSITIVE = 1


def classify(value: float, threshold: float = 0.0) -> Ternary:
    """Map a scalar to {-1, 0, +1}; the neutral band is inclusive."""
    if threshold < 0:
        raise ValueError("threshold must be non-negative")
    if value < -threshold:
        return Ternary.NEGATIVE
    if value > threshold:
        return Ternary.POSITIVE
    return Ternary.NEUTRAL


class TaskStatus(str, Enum):
    QUEUED = "queued"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    QUARANTINED = "quarantined"


@dataclass(frozen=True)
class TaskSpec:
    task_id: str
    action: str
    payload: Mapping[str, Any] = field(default_factory=dict)
    seed: int = 0
    priority: int = 0
    idempotency_key: str | None = None

    def canonical_bytes(self) -> bytes:
        if not self.task_id or not self.action:
            raise ValueError("task_id and action are required")
        return json.dumps(
            {
                "task_id": self.task_id,
                "action": self.action,
                "payload": self.payload,
                "seed": self.seed,
                "priority": self.priority,
                "idempotency_key": self.idempotency_key,
            },
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
            allow_nan=False,
        ).encode("utf-8")

    @property
    def digest(self) -> str:
        return hashlib.sha256(self.canonical_bytes()).hexdigest()


@dataclass(frozen=True)
class Budget:
    max_tasks: int = 256
    max_payload_bytes: int = 64_000
    max_attempts: int = 2

    def __post_init__(self) -> None:
        if self.max_tasks < 1 or self.max_payload_bytes < 1 or self.max_attempts < 1:
            raise ValueError("all budget limits must be positive")


@dataclass(frozen=True)
class ActionPolicy:
    allowed_actions: frozenset[str] = frozenset({"inspect", "analyze", "test"})
    budget: Budget = field(default_factory=Budget)

    def permits(self, action: str) -> bool:
        return action in self.allowed_actions


@dataclass(frozen=True)
class AuditEvent:
    sequence: int
    task_id: str
    event: str
    detail: str = ""


@dataclass
class _TaskRecord:
    spec: TaskSpec
    status: TaskStatus = TaskStatus.QUEUED
    attempts: int = 0
    result: Any = None
    error: str | None = None


Handler = Callable[[Mapping[str, Any], int], Any]


class AgentRuntime:
    """Deterministic single-dispatch runtime; handlers are explicit capabilities."""

    def __init__(self, policy: ActionPolicy | None = None) -> None:
        self.policy = policy or ActionPolicy()
        self._handlers: dict[str, Handler] = {}
        self._records: dict[str, _TaskRecord] = {}
        self._idempotency: dict[str, str] = {}
        self._queue: deque[str] = deque()
        self._quarantined: set[str] = set()
        self._audit: list[AuditEvent] = []

    @property
    def audit_log(self) -> tuple[AuditEvent, ...]:
        return tuple(self._audit)

    @property
    def quarantined_tasks(self) -> frozenset[str]:
        return frozenset(self._quarantined)

    def register_handler(self, action: str, handler: Handler) -> None:
        if not self.policy.permits(action):
            raise PermissionError(f"action is not allowlisted: {action}")
        if action in self._handlers:
            raise ValueError(f"handler already registered: {action}")
        self._handlers[action] = handler

    def _record_event(self, task_id: str, event: str, detail: str = "") -> None:
        self._audit.append(AuditEvent(len(self._audit) + 1, task_id, event, detail))

    def submit(self, spec: TaskSpec) -> str:
        encoded = spec.canonical_bytes()
        if len(encoded) > self.policy.budget.max_payload_bytes:
            raise ValueError("task exceeds payload budget")
        if not self.policy.permits(spec.action):
            self._quarantined.add(spec.task_id)
            self._record_event(spec.task_id, "quarantined", "action_not_allowlisted")
            raise PermissionError(f"action is not allowlisted: {spec.action}")
        if spec.action not in self._handlers:
            raise ValueError(f"no handler registered for action: {spec.action}")
        if spec.idempotency_key:
            prior = self._idempotency.get(spec.idempotency_key)
            if prior is not None:
                return prior
        if spec.task_id in self._records:
            existing = self._records[spec.task_id].spec.digest
            if existing != spec.digest:
                raise ValueError("task_id collision with different task content")
            return spec.task_id
        if len(self._records) >= self.policy.budget.max_tasks:
            raise RuntimeError("task budget exhausted")
        self._records[spec.task_id] = _TaskRecord(spec=spec)
        if spec.idempotency_key:
            self._idempotency[spec.idempotency_key] = spec.task_id
        # Stable priority order: higher priority first, task_id breaks ties.
        pending = list(self._queue) + [spec.task_id]
        pending.sort(key=lambda task_id: (
            -self._records[task_id].spec.priority, task_id
        ))
        self._queue = deque(pending)
        self._record_event(spec.task_id, "queued", spec.digest)
        return spec.task_id

    def run_one(self) -> tuple[str, Any] | None:
        """Run one queued task. Returns None when idle; never spins or polls."""
        if not self._queue:
            return None
        task_id = self._queue.popleft()
        record = self._records[task_id]
        record.status = TaskStatus.RUNNING
        self._record_event(task_id, "started")
        handler = self._handlers[record.spec.action]
        while record.attempts < self.policy.budget.max_attempts:
            record.attempts += 1
            try:
                result = handler(record.spec.payload, record.spec.seed)
                record.result = result
                record.status = TaskStatus.SUCCEEDED
                self._record_event(task_id, "succeeded", f"attempt={record.attempts}")
                return task_id, result
            except Exception as exc:  # bounded retry; exception text is audit-only
                record.error = f"{type(exc).__name__}: {exc}"
                self._record_event(task_id, "attempt_failed", f"attempt={record.attempts}")
        record.status = TaskStatus.QUARANTINED
        self._quarantined.add(task_id)
        self._record_event(task_id, "quarantined", "retry_budget_exhausted")
        return task_id, None

    def status(self, task_id: str) -> TaskStatus:
        return self._records[task_id].status

    def result(self, task_id: str) -> Any:
        return self._records[task_id].result
