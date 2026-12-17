"""Machine-checkable life-first policy constraints."""
from dataclasses import dataclass
from enum import IntEnum
class Decision(IntEnum):
    DENY = -1
    ABSTAIN = 0
    ALLOW = 1
@dataclass(frozen=True)
class LifeFirstEvidence:
    imminent_human_harm: bool | None
    dignity_impact_assessed: bool | None
    consent_verified: bool | None
    purpose_non_extractive: bool | None
    telemetry_disabled_or_explicitly_consented: bool | None
    efficiency_or_revenue_pressure_only: bool = False
def evaluate_life_first(evidence: LifeFirstEvidence) -> Decision:
    values = (evidence.imminent_human_harm, evidence.dignity_impact_assessed,
              evidence.consent_verified, evidence.purpose_non_extractive,
              evidence.telemetry_disabled_or_explicitly_consented)
    if any(type(v) is not bool and v is not None for v in values): return Decision.ABSTAIN
    if evidence.imminent_human_harm is True: return Decision.DENY
    if evidence.purpose_non_extractive is False or evidence.consent_verified is False:
        return Decision.DENY
    if evidence.efficiency_or_revenue_pressure_only: return Decision.ABSTAIN
    if any(v is None for v in values): return Decision.ABSTAIN
    if evidence.dignity_impact_assessed is not True: return Decision.ABSTAIN
    if evidence.telemetry_disabled_or_explicitly_consented is not True: return Decision.ABSTAIN
    return Decision.ALLOW
