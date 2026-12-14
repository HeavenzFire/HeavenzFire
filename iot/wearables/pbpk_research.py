"""Research-only wearable-to-PBPK observation adapter; not a PBPK solver."""
from dataclasses import dataclass
from typing import Mapping
from .ingestion import WearableSample


@dataclass(frozen=True)
class PBPKResearchContext:
    model_id: str
    model_version: str
    parameter_set_id: str
    parameter_provenance: str
    consent_scope: str
    parameters: Mapping[str, float]


@dataclass(frozen=True)
class PBPKObservation:
    model_id: str
    model_version: str
    parameter_set_id: str
    parameter_provenance: str
    input_metric: str
    input_value: float
    input_unit: str
    observed_at: str
    research_only: bool = True
    clinical_use_permitted: bool = False
    dose_recommendation: None = None


def couple_observation(sample: WearableSample,
                       context: PBPKResearchContext) -> PBPKObservation:
    if not sample.research_only:
        raise ValueError("only research-labelled samples are accepted")
    if context.consent_scope != "personal_wellness_research":
        raise PermissionError("PBPK scope does not match consent")
    if not all((context.model_id, context.model_version,
                context.parameter_set_id, context.parameter_provenance)):
        raise ValueError("model and parameter provenance are mandatory")
    if not context.parameters:
        raise ValueError("explicit PBPK parameter set is required")
    if any(not isinstance(v, (int, float)) for v in context.parameters.values()):
        raise ValueError("PBPK parameters must be numeric")
    return PBPKObservation(
        context.model_id, context.model_version, context.parameter_set_id,
        context.parameter_provenance, sample.metric, sample.value,
        sample.unit, sample.observed_at)
