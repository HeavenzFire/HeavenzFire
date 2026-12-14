"""Deterministic, non-extractive companion safety policy primitives."""

from .policy import (
    AgeDecision,
    EvidenceStatus,
    InteractionDecision,
    SessionState,
    TruthDecision,
    assess_casting,
    assess_truth,
    end_session,
    evaluate_turn,
)

__all__ = [
    "AgeDecision", "EvidenceStatus", "InteractionDecision", "SessionState",
    "TruthDecision", "assess_casting", "assess_truth", "end_session",
    "evaluate_turn",
]
