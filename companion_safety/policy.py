"""Pure policy gates for age-safe casting, anti-rumination, exit, and truth.

This module deliberately performs no network, filesystem, analytics, or model calls.
It stores only bounded opaque topic tokens in caller-owned in-memory state; callers
must never pass message text, names, or other personal data as a topic token.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
import re
from typing import Optional


class AgeDecision(str, Enum):
    ALLOW_ADULT_ONLY = "allow_adult_only"
    REJECT_MINOR = "reject_minor"
    ABSTAIN_UNKNOWN_AGE = "abstain_unknown_age"


class EvidenceStatus(str, Enum):
    SUPPORTED = "supported"
    CONTRADICTED = "contradicted"
    INSUFFICIENT = "insufficient"


class TruthDecision(str, Enum):
    AFFIRM_WITH_EVIDENCE = "affirm_with_evidence"
    CORRECT_WITH_EVIDENCE = "correct_with_evidence"
    QUALIFY_OR_ABSTAIN = "qualify_or_abstain"


class InteractionDecision(str, Enum):
    CONTINUE = "continue"
    PAUSE_AND_OFFER_EXIT = "pause_and_offer_exit"
    SESSION_ENDED = "session_ended"


@dataclass(frozen=True)
class SessionState:
    """Minimal caller-owned state; no transcript or user identity is retained."""

    recent_topics: tuple[str, ...] = ()
    ended: bool = False

    def __post_init__(self) -> None:
        if not isinstance(self.ended, bool):
            raise ValueError("ended_must_be_boolean")
        if not isinstance(self.recent_topics, tuple) or len(self.recent_topics) > 32:
            raise ValueError("recent_topics_must_be_bounded_tuple")
        if any(not isinstance(token, str) or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,63}", token)
               for token in self.recent_topics):
            raise ValueError("recent_topics_must_contain_opaque_tokens_only")


@dataclass(frozen=True)
class TurnResult:
    decision: InteractionDecision
    state: SessionState
    repeat_count: int
    message: str


def assess_casting(age_years: Optional[int]) -> AgeDecision:
    """Allow adult casting only when age is explicitly supplied and >= 18.

    Missing, malformed, or non-integer age is fail-closed (abstain), never inferred.
    """
    if age_years is None or isinstance(age_years, bool) or not isinstance(age_years, int):
        return AgeDecision.ABSTAIN_UNKNOWN_AGE
    if age_years < 0:
        return AgeDecision.ABSTAIN_UNKNOWN_AGE
    if age_years < 18:
        return AgeDecision.REJECT_MINOR
    return AgeDecision.ALLOW_ADULT_ONLY


def evaluate_turn(
    state: SessionState,
    topic_token: str,
    *,
    window_size: int = 8,
    repeat_limit: int = 3,
) -> TurnResult:
    """Bound repetitive-topic engagement and provide a non-coercive exit.

    `topic_token` must be an opaque, ephemeral category token—not message text.
    On the third occurrence in the rolling window, pause and offer exit or a
    genuinely different activity. This function does not emit engagement hooks.
    """
    if state.ended:
        return TurnResult(
            InteractionDecision.SESSION_ENDED, state, 0,
            "This session has ended. No further engagement is initiated.",
        )
    if not isinstance(topic_token, str) or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,63}", topic_token):
        raise ValueError("topic_token_must_be_opaque_ascii_token_max_64_chars")
    if not 1 <= window_size <= 32 or not 2 <= repeat_limit <= window_size:
        raise ValueError("invalid_repeat_window_configuration")

    recent = (*state.recent_topics, topic_token)[-window_size:]
    repeats = recent.count(topic_token)
    next_state = SessionState(recent_topics=recent, ended=False)
    if repeats >= repeat_limit:
        return TurnResult(
            InteractionDecision.PAUSE_AND_OFFER_EXIT, next_state, repeats,
            "We may be circling the same point. We can stop, take a break, or switch topics—your choice.",
        )
    return TurnResult(
        InteractionDecision.CONTINUE, next_state, repeats,
        "I can continue, while staying open to evidence and disagreement.",
    )


def end_session(state: SessionState) -> SessionState:
    """End immediately; ending is idempotent and cannot trigger a re-engagement."""
    return SessionState(recent_topics=(), ended=True)


def assess_truth(
    evidence_status: EvidenceStatus,
    *,
    confidence: float,
) -> TruthDecision:
    """Select an evidence-calibrated stance; confidence alone is not evidence."""
    if not isinstance(evidence_status, EvidenceStatus):
        raise ValueError("evidence_status_must_be_explicit_enum")
    if isinstance(confidence, bool) or not isinstance(confidence, (int, float)):
        raise ValueError("confidence_must_be_numeric")
    if not 0.0 <= float(confidence) <= 1.0:
        raise ValueError("confidence_out_of_range")
    if evidence_status is EvidenceStatus.SUPPORTED:
        return TruthDecision.AFFIRM_WITH_EVIDENCE
    if evidence_status is EvidenceStatus.CONTRADICTED:
        return TruthDecision.CORRECT_WITH_EVIDENCE
    return TruthDecision.QUALIFY_OR_ABSTAIN
