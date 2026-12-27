"""Typed synthetic-case models and integrity-checked state continuity."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
import hashlib
import json
from typing import Any


def _canonical(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()


@dataclass
class BodyState:
    """Synthetic body-state vector; values are arbitrary simulator units."""
    case_id: str
    synthetic: bool = True
    anatomy: dict[str, str] = field(default_factory=dict)
    physiology: dict[str, float] = field(default_factory=dict)
    findings: list[dict[str, Any]] = field(default_factory=list)
    device_state: dict[str, str] = field(default_factory=dict)
    timeline: list[dict[str, Any]] = field(default_factory=list)
    revision: int = 0

    def validate(self) -> None:
        if not self.synthetic:
            raise ValueError("Only synthetic cases are permitted")
        if not self.case_id or len(self.case_id) > 80:
            raise ValueError("case_id must be a nonempty synthetic identifier")
        if self.revision < 0:
            raise ValueError("revision cannot be negative")
        for key, value in self.physiology.items():
            if not isinstance(key, str) or not isinstance(value, (int, float)):
                raise ValueError("physiology must map labels to numeric simulator values")


@dataclass(frozen=True)
class StateSnapshot:
    payload: dict[str, Any]
    sha256: str

    @classmethod
    def capture(cls, state: BodyState) -> "StateSnapshot":
        state.validate()
        payload = asdict(state)
        return cls(payload=payload, sha256=hashlib.sha256(_canonical(payload)).hexdigest())

    def restore(self) -> BodyState:
        actual = hashlib.sha256(_canonical(self.payload)).hexdigest()
        if actual != self.sha256:
            raise ValueError("snapshot integrity check failed")
        state = BodyState(**self.payload)
        state.validate()
        return state


@dataclass(frozen=True)
class ImagingStudy:
    modality: str
    body_region: str
    synthetic_asset_id: str
    acquisition_context: str
    findings: tuple[str, ...] = ()

    def validate(self) -> None:
        if not all((self.modality, self.body_region, self.synthetic_asset_id, self.acquisition_context)):
            raise ValueError("imaging metadata fields are required")
        if not self.synthetic_asset_id.startswith("SYN-"):
            raise ValueError("only synthetic imaging asset identifiers are allowed")


@dataclass(frozen=True)
class PathologyRecord:
    specimen_id: str
    tissue_site: str
    teaching_summary: str
    classification_system: str
    synthetic: bool = True

    def validate(self) -> None:
        if not self.synthetic or not self.specimen_id.startswith("SYN-"):
            raise ValueError("pathology records must be synthetic")
        if not all((self.tissue_site, self.teaching_summary, self.classification_system)):
            raise ValueError("pathology teaching fields are required")


@dataclass(frozen=True)
class ProcedureRubric:
    procedure: str
    required_steps: tuple[str, ...]
    critical_steps: tuple[str, ...] = ()

    def score(self, completed_steps: list[str]) -> "Assessment":
        if not self.required_steps:
            raise ValueError("rubric requires at least one step")
        completed = set(completed_steps)
        known = set(self.required_steps)
        if not completed <= known:
            raise ValueError("completed steps contain items outside this rubric")
        missing_critical = sorted(set(self.critical_steps) - completed)
        if not set(self.critical_steps) <= known:
            raise ValueError("critical steps must be required steps")
        score = round(100 * len(completed & known) / len(known))
        return Assessment(self.procedure, score, tuple(sorted(completed)),
                          tuple(sorted(set(self.required_steps) - completed)),
                          tuple(missing_critical), "training-only; not credentialing")


@dataclass(frozen=True)
class Assessment:
    procedure: str
    score_percent: int
    completed_steps: tuple[str, ...]
    omitted_steps: tuple[str, ...]
    omitted_critical_steps: tuple[str, ...]
    interpretation: str
