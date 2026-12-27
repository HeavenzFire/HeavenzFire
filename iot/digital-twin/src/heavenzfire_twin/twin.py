"""Deterministic device/home digital twin with fail-closed interlocks.

This module has no I/O and cannot actuate hardware.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from hashlib import sha256
import json
import math
from typing import Mapping


@dataclass(frozen=True)
class Asset:
    asset_id: str
    owner_id: str
    owner_verified: bool
    kind: str
    limits: Mapping[str, tuple[float, float]]
    max_observation_age: int = 30

    def __post_init__(self) -> None:
        if not self.asset_id or not self.owner_id:
            raise ValueError("asset_id and owner_id are required")
        if self.max_observation_age < 0:
            raise ValueError("max_observation_age must be non-negative")
        for key, bounds in self.limits.items():
            if len(bounds) != 2 or not all(math.isfinite(x) for x in bounds):
                raise ValueError(f"invalid finite bounds for {key}")
            if bounds[0] > bounds[1]:
                raise ValueError(f"reversed bounds for {key}")


@dataclass(frozen=True)
class TwinState:
    asset_id: str
    observed: Mapping[str, float]
    observed_at: int
    version: int = 1

    def __post_init__(self) -> None:
        if self.observed_at < 0 or self.version < 1:
            raise ValueError("invalid observation timestamp or version")
        if any(not math.isfinite(v) for v in self.observed.values()):
            raise ValueError("observed values must be finite")


@dataclass(frozen=True)
class ProposedChange:
    asset_id: str
    changes: Mapping[str, float]
    reason: str = "unspecified"

    def __post_init__(self) -> None:
        if not self.changes:
            raise ValueError("proposal must contain at least one change")
        if any(not math.isfinite(v) for v in self.changes.values()):
            raise ValueError("proposed values must be finite")


@dataclass(frozen=True)
class SimulationResult:
    asset_id: str
    source_version: int
    projected: Mapping[str, float]
    proposal_digest: str
    passed: bool
    violations: tuple[str, ...] = ()


@dataclass(frozen=True)
class SafetyDecision:
    allowed: bool
    reasons: tuple[str, ...]
    proposal_digest: str
    simulation_digest: str


def _canonical_digest(payload: object) -> str:
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return sha256(encoded.encode("utf-8")).hexdigest()


def _proposal_payload(proposal: ProposedChange) -> dict:
    return {
        "asset_id": proposal.asset_id,
        "changes": dict(sorted(proposal.changes.items())),
        "reason": proposal.reason,
    }


def simulate(
    asset: Asset,
    state: TwinState,
    proposal: ProposedChange,
    *,
    now: int,
) -> SimulationResult:
    """Project a proposal without I/O; unknown channels and invalid bounds fail."""
    violations: list[str] = []
    if now < 0:
        violations.append("invalid_clock")
    if state.asset_id != asset.asset_id or proposal.asset_id != asset.asset_id:
        violations.append("asset_identity_mismatch")

    projected = dict(state.observed)
    for channel, value in proposal.changes.items():
        bounds = asset.limits.get(channel)
        if bounds is None:
            violations.append(f"unknown_channel:{channel}")
            continue
        if not math.isfinite(value) or not bounds[0] <= value <= bounds[1]:
            violations.append(f"out_of_bounds:{channel}")
            continue
        projected[channel] = float(value)

    digest = _canonical_digest(_proposal_payload(proposal))
    return SimulationResult(
        asset_id=asset.asset_id,
        source_version=state.version,
        projected=projected,
        proposal_digest=digest,
        passed=not violations,
        violations=tuple(sorted(set(violations))),
    )


def authorize_proposal(
    asset: Asset,
    state: TwinState,
    proposal: ProposedChange,
    simulation: SimulationResult | None,
    *,
    now: int,
    emergency_stop: bool,
) -> SafetyDecision:
    """Fail-closed policy decision; never dispatches or touches a device."""
    reasons: list[str] = []
    if not asset.owner_verified:
        reasons.append("ownership_not_verified")
    if asset.owner_id.casefold() != "zach":
        reasons.append("owner_not_authorized")
    if state.asset_id != asset.asset_id or proposal.asset_id != asset.asset_id:
        reasons.append("asset_identity_mismatch")
    if emergency_stop:
        reasons.append("emergency_stop_active")
    if now < state.observed_at:
        reasons.append("clock_before_observation")
    elif now - state.observed_at > asset.max_observation_age:
        reasons.append("stale_observation")
    if simulation is None:
        reasons.append("simulation_required")
    else:
        if not simulation.passed:
            reasons.append("simulation_failed")
        if simulation.asset_id != asset.asset_id:
            reasons.append("simulation_asset_mismatch")
        if simulation.source_version != state.version:
            reasons.append("simulation_state_version_mismatch")
        expected_digest = _canonical_digest(_proposal_payload(proposal))
        if simulation.proposal_digest != expected_digest:
            reasons.append("simulation_proposal_mismatch")
    if asset.kind not in {"thermostat", "light", "plug", "sensor", "hvac", "shade"}:
        reasons.append("unsupported_asset_kind")

    simulation_digest = _canonical_digest({
        "asset_id": simulation.asset_id,
        "source_version": simulation.source_version,
        "projected": dict(sorted(simulation.projected.items())),
        "proposal_digest": simulation.proposal_digest,
        "passed": simulation.passed,
        "violations": list(simulation.violations),
    }) if simulation is not None else ""
    proposal_digest = _canonical_digest(_proposal_payload(proposal))
    return SafetyDecision(
        allowed=not reasons,
        reasons=tuple(sorted(set(reasons))),
        proposal_digest=proposal_digest,
        simulation_digest=simulation_digest,
    )
