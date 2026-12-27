"""Bounded serial in-process scheduler for quantum experiments.

Cross-session coordination is provided separately by QuantumLab/coordination.
This scheduler deliberately executes one quantum job at a time per process.
"""
from __future__ import annotations

from collections import deque
from copy import deepcopy
import uuid

from .api import compile, execute, verify


class DuplicateJobError(ValueError):
    pass


class QueueFullError(RuntimeError):
    pass


class ExecutionScheduler:
    def __init__(self, *, max_pending: int = 4, backend: str = "simulator"):
        if not isinstance(max_pending, int) or isinstance(max_pending, bool) or not 1 <= max_pending <= 32:
            raise ValueError("max_pending must be between 1 and 32")
        self.max_pending = max_pending
        self.backend = backend
        self._queue = deque()
        self._jobs = {}
        self._results = {}
        self._keys = set()
        self._running = False

    def submit(self, circuit: dict, *, idempotency_key: str, shots: int = 1024,
               seed: int = 369) -> dict:
        key = str(idempotency_key).strip()
        if not key:
            raise ValueError("idempotency_key is required")
        if key in self._keys:
            raise DuplicateJobError(f"duplicate idempotency key: {key}")
        if len(self._queue) >= self.max_pending:
            raise QueueFullError("quantum execution queue is full")
        job = {"job_id": uuid.uuid4().hex, "idempotency_key": key,
               "status": "queued", "backend": self.backend,
               "shots": shots, "seed": seed, "circuit": deepcopy(circuit), "error": None}
        self._queue.append(job["job_id"])
        self._jobs[job["job_id"]] = job
        self._keys.add(key)
        return {k: v for k, v in job.items() if k != "circuit"}

    def run_next(self) -> dict | None:
        if self._running:
            raise RuntimeError("scheduler is already executing a job")
        if not self._queue:
            return None
        job_id = self._queue.popleft()
        job = self._jobs[job_id]
        job["status"] = "running"
        self._running = True
        try:
            compiled = compile(job["circuit"], backend=job["backend"])
            result = execute(compiled, shots=job["shots"], seed=job["seed"])
            verification = verify(result)
            if not verification["valid"]:
                raise RuntimeError("experiment verification failed: " + "; ".join(verification["failures"]))
            self._results[job_id] = result
            job["status"] = "completed"
        except Exception as exc:
            job["status"] = "failed"
            job["error"] = str(exc)[:2000]
        finally:
            self._running = False
        return {k: v for k, v in job.items() if k != "circuit"}

    def result(self, job_id: str) -> dict:
        if job_id not in self._results:
            raise KeyError(f"no successful result for job {job_id}")
        return self._results[job_id]

    def status(self, job_id: str) -> dict:
        if job_id not in self._jobs:
            raise KeyError(job_id)
        return {k: v for k, v in self._jobs[job_id].items() if k != "circuit"}

    def pending_count(self) -> int:
        return len(self._queue)
