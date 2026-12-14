"""Q8 bounded migration primitives; metadata only, no credential or device I/O."""
from __future__ import annotations
from collections import deque
from dataclasses import dataclass
from enum import IntEnum
from hashlib import sha256
from typing import Iterable

class Phase(IntEnum):
    PREFLIGHT = 0
    STAGED = 1
    IDENTITY_READY = 2
    MEMORY_READY = 3
    LOAD_READY = 4
    VALIDATED = 5
    CUTOVER = 6
    ROLLED_BACK = 7

@dataclass(frozen=True)
class GateResult:
    admitted: bool
    reason: str

class QuotaGate:
    """Strict local admission gate. It never retries, rotates identities, or bypasses quotas."""
    def __init__(self, request_limit: int, window_seconds: float, max_inflight: int):
        if request_limit < 1 or window_seconds <= 0 or max_inflight < 1:
            raise ValueError("limits must be positive")
        self.request_limit = request_limit
        self.window_seconds = window_seconds
        self.max_inflight = max_inflight
        self._starts: deque[float] = deque()
        self._inflight = 0

    @property
    def inflight(self) -> int:
        return self._inflight

    def try_start(self, now: float) -> GateResult:
        while self._starts and now - self._starts[0] >= self.window_seconds:
            self._starts.popleft()
        if self._inflight >= self.max_inflight:
            return GateResult(False, "concurrency_limit")
        if len(self._starts) >= self.request_limit:
            return GateResult(False, "quota_window_exhausted")
        self._starts.append(now)
        self._inflight += 1
        return GateResult(True, "admitted")

    def finish(self) -> None:
        if self._inflight <= 0:
            raise RuntimeError("finish without an admitted operation")
        self._inflight -= 1

def batch_count(total_items: int, batch_size: int) -> int:
    if total_items < 0 or batch_size < 1:
        raise ValueError("total_items must be nonnegative and batch_size positive")
    return (total_items + batch_size - 1) // batch_size

def digest_bytes(payload: bytes) -> str:
    """Return integrity metadata for caller-supplied export bytes; does not store the bytes."""
    return sha256(payload).hexdigest()

def advance_phase(current: Phase, target: Phase, checks: Iterable[str]) -> Phase:
    """Advance exactly one phase when its required evidence is present."""
    evidence = set(checks)
    if current == Phase.ROLLED_BACK:
        raise ValueError("rolled-back migrations are terminal")
    if target == Phase.ROLLED_BACK:
        return target
    if target != current + 1:
        raise ValueError("migration phases must advance exactly one step")
    required = {
        Phase.STAGED: {"inventory_signed", "capacity_reserved", "rollback_snapshot_verified"},
        Phase.IDENTITY_READY: {"identity_envelope_verified", "owner_key_custody_confirmed"},
        Phase.MEMORY_READY: {"memory_manifest_verified", "memory_import_dry_run_passed"},
        Phase.LOAD_READY: {"quota_budget_configured", "bounded_batches_configured", "egress_policy_verified"},
        Phase.VALIDATED: {"health_checks_passed", "offline_replay_passed", "device_ownership_verified"},
        Phase.CUTOVER: {"zach_approval", "rollback_drill_passed", "muse_verification"},
    }.get(target, set())
    missing = required - evidence
    if missing:
        raise ValueError("missing evidence: " + ",".join(sorted(missing)))
    return target

def rollback_target(previous_runtime_id: str, current_runtime_id: str) -> str:
    """Return the previously verified runtime identifier; never performs a rollback."""
    if not previous_runtime_id or previous_runtime_id == current_runtime_id:
        raise ValueError("a distinct verified previous runtime is required")
    return previous_runtime_id
