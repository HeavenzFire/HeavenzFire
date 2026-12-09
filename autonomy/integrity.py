"""Evidence gates for truthful, authorized, non-exploitative autonomy.

This layer composes with the existing capability/resource policy. It never
executes work or grants permissions. Unknown evidence defers; a verified
violation rejects. All checks are deterministic and side-effect free.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

from .policy import (
    ActionRequest,
    CapabilityPolicy,
    Decision,
    DecisionRecord,
    evaluate,
)


@dataclass(frozen=True)
class IntegrityEvidence:
    """Evidence required before an otherwise-approved action may proceed.

    Each field is tri-state: True means verified, False means a known
    violation, and None means unknown/not yet established.
    """

    claims_evidence_verified: Optional[bool] = None
    material_failures_disclosed: Optional[bool] = None
    scope_authorized: Optional[bool] = None
    consent_verified: Optional[bool] = None
    non_exploitative: Optional[bool] = None
    material_uncertainty_disclosed: Optional[bool] = None

    def __post_init__(self) -> None:
        for name, value in self.__dict__.items():
            if value is not None and type(value) is not bool:
                raise TypeError(f"{name} must be True, False, or None")


_REQUIRED = (
    "claims_evidence_verified",
    "material_failures_disclosed",
    "scope_authorized",
    "consent_verified",
    "non_exploitative",
    "material_uncertainty_disclosed",
)


def evaluate_integrity(
    request: ActionRequest,
    policy: CapabilityPolicy,
    evidence: IntegrityEvidence,
) -> DecisionRecord:
    """Approve only when capability policy and all integrity evidence pass.

    Known violations reject even if other evidence is missing. Missing
    evidence defers. The function deliberately fails closed.
    """
    base = evaluate(request, policy)
    if base.decision is not Decision.APPROVE:
        return base

    failures = [name for name in _REQUIRED if getattr(evidence, name) is False]
    if failures:
        return DecisionRecord(
            request.task_id,
            Decision.REJECT,
            "integrity_violation:" + ",".join(failures),
            policy_version="1.integrity",
        )

    unknown = [name for name in _REQUIRED if getattr(evidence, name) is None]
    if unknown:
        return DecisionRecord(
            request.task_id,
            Decision.DEFER,
            "integrity_evidence_missing:" + ",".join(unknown),
            policy_version="1.integrity",
        )

    return DecisionRecord(
        request.task_id,
        Decision.APPROVE,
        "capability_and_integrity_evidence_verified",
        policy_version="1.integrity",
    )
