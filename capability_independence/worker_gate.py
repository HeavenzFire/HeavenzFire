"""Compose CIL tool grants with the bounded autonomy ternary policy.

This is a dispatch decision only. It does not execute the requested action or
replace operating-system isolation and resource enforcement.
"""
from __future__ import annotations

from typing import FrozenSet

from autonomy.policy import ActionRequest, CapabilityPolicy, Decision, DecisionRecord, evaluate
from .registry import Capability, ToolRegistry


def evaluate_dispatch(
    request: ActionRequest,
    policy: CapabilityPolicy,
    registry: ToolRegistry,
    tool_name: str,
    grants: FrozenSet[Capability],
) -> DecisionRecord:
    """Approve only when both policy and every registered tool grant approve.

    Ternary DEFER/REJECT decisions are preserved. An unknown CIL capability,
    missing tool, or incomplete grant set fails closed as REJECT.
    """
    policy_decision = evaluate(request, policy)
    if policy_decision.decision is not Decision.APPROVE:
        return policy_decision

    try:
        Capability(request.capability)
    except ValueError:
        return DecisionRecord(request.task_id, Decision.REJECT,
                              "unknown_cil_capability")

    if not registry.authorize(tool_name, grants):
        return DecisionRecord(request.task_id, Decision.REJECT,
                              "cil_tool_capability_denied")

    return DecisionRecord(request.task_id, Decision.APPROVE,
                          "within_policy_and_cil_grants",
                          policy_decision.policy_version)
