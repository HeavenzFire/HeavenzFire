"""Fail-closed ternary authorization for routine autonomous work.

This module decides whether a task is within a pre-authorized capability envelope.
It does not execute tasks, grant OS permissions, or replace platform security.
"""
from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum
from typing import FrozenSet


class Decision(IntEnum):
    REJECT = -1
    DEFER = 0
    APPROVE = 1


@dataclass(frozen=True)
class ResourceBudget:
    max_cpu_seconds: int
    max_memory_mb: int
    max_network_bytes: int = 0

    def __post_init__(self) -> None:
        if min(self.max_cpu_seconds, self.max_memory_mb, self.max_network_bytes) < 0:
            raise ValueError("resource budgets must be non-negative")


@dataclass(frozen=True)
class ActionRequest:
    task_id: str
    action: str
    capability: str
    cpu_seconds: int
    memory_mb: int
    network_bytes: int = 0
    reversible: bool = True
    externally_consequential: bool = False
    idempotency_key: str = ""
    inputs_digest: str = ""

    def __post_init__(self) -> None:
        if not self.task_id or not self.action or not self.capability:
            raise ValueError("task_id, action, and capability are required")
        if min(self.cpu_seconds, self.memory_mb, self.network_bytes) < 0:
            raise ValueError("requested resources must be non-negative")


@dataclass(frozen=True)
class CapabilityPolicy:
    allowed_actions: FrozenSet[str]
    allowed_capabilities: FrozenSet[str]
    budget: ResourceBudget
    require_reversible: bool = True
    require_idempotency_key: bool = True
    require_inputs_digest: bool = True


@dataclass(frozen=True)
class DecisionRecord:
    task_id: str
    decision: Decision
    reason: str
    policy_version: str = "1"


def evaluate(request: ActionRequest, policy: CapabilityPolicy) -> DecisionRecord:
    """Return a deterministic ternary decision; uncertainty always defers."""
    if request.action not in policy.allowed_actions:
        return DecisionRecord(request.task_id, Decision.REJECT, "action_not_allowlisted")
    if request.capability not in policy.allowed_capabilities:
        return DecisionRecord(request.task_id, Decision.REJECT, "capability_not_granted")
    if request.externally_consequential:
        return DecisionRecord(request.task_id, Decision.REJECT, "external_consequence_requires_escalation")
    if policy.require_reversible and not request.reversible:
        return DecisionRecord(request.task_id, Decision.REJECT, "irreversible_action_not_pre_authorized")
    if request.cpu_seconds > policy.budget.max_cpu_seconds:
        return DecisionRecord(request.task_id, Decision.REJECT, "cpu_budget_exceeded")
    if request.memory_mb > policy.budget.max_memory_mb:
        return DecisionRecord(request.task_id, Decision.REJECT, "memory_budget_exceeded")
    if request.network_bytes > policy.budget.max_network_bytes:
        return DecisionRecord(request.task_id, Decision.REJECT, "network_budget_exceeded")
    if policy.require_idempotency_key and not request.idempotency_key:
        return DecisionRecord(request.task_id, Decision.DEFER, "missing_idempotency_key")
    if policy.require_inputs_digest and not request.inputs_digest:
        return DecisionRecord(request.task_id, Decision.DEFER, "missing_inputs_digest")
    return DecisionRecord(request.task_id, Decision.APPROVE, "within_pre_authorized_envelope")
