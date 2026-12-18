"""Fail-closed authorization gate for any identifiable Steve Jobs likeness or voice use.

This module is a technical policy control, not legal advice or proof of rights ownership.
No permission is inferred from silence, public availability, possession, or a rig/avatar.
"""
from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import FrozenSet


AUTHOR = "Zachary Dakota Hulse"
REQUIRED_CLEARANCES: FrozenSet[str] = frozenset({
    "estate_or_authorized_representative",
    "likeness_and_publicity",
    "recording_and_transcript",
    "digital_replica_and_voice",
    "training_and_dataset",
    "platform_and_distribution",
    "counsel_review",
})


class Decision(str, Enum):
    DENY = "DENY"
    ABSTAIN = "ABSTAIN"
    ALLOW = "ALLOW"


@dataclass(frozen=True)
class RightsEvidence:
    """Evidence references must identify signed, scope-matched written grants."""
    written_authorization: bool = False
    clearances: FrozenSet[str] = frozenset()
    evidence_ids: FrozenSet[str] = frozenset()
    permitted_uses: FrozenSet[str] = frozenset()
    prohibited_uses: FrozenSet[str] = frozenset()
    revocable: bool = True
    deletion_commitment: bool = False
    disclosure_required: bool = True
    identity: str = "steve_jobs"


def evaluate_rights(
    evidence: RightsEvidence | None,
    requested_use: str,
    *,
    identifiable: bool = True,
) -> Decision:
    """Return DENY/ABSTAIN/ALLOW; missing or malformed evidence never grants."""
    if not isinstance(requested_use, str) or not requested_use.strip():
        return Decision.DENY
    if not identifiable:
        return Decision.ABSTAIN
    if evidence is None:
        return Decision.DENY
    if evidence.identity != "steve_jobs":
        return Decision.DENY
    if not evidence.written_authorization:
        return Decision.DENY
    if not REQUIRED_CLEARANCES.issubset(evidence.clearances):
        return Decision.ABSTAIN
    if not evidence.evidence_ids or any(not item.strip() for item in evidence.evidence_ids):
        return Decision.ABSTAIN
    if requested_use in evidence.prohibited_uses:
        return Decision.DENY
    if requested_use not in evidence.permitted_uses:
        return Decision.DENY
    if not evidence.revocable or not evidence.deletion_commitment or not evidence.disclosure_required:
        return Decision.ABSTAIN
    return Decision.ALLOW
