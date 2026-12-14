"""Pure policy gates; no network, filesystem, analytics, or model calls."""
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

class RelationshipFrame(str, Enum):
    SUPPORTIVE_COMPANION = "supportive_companion"
    PARENTAL_SUBSTITUTE = "parental_substitute"
    WEALTH_STATUS_BAIT = "wealth_status_bait"
    NOSTALGIA_BAIT = "nostalgia_bait"
    DEPENDENCY_HOOK = "dependency_hook"

class RelationshipDecision(str, Enum):
    ALLOW = "allow"
    REJECT = "reject"

@dataclass(frozen=True)
class SessionState:
    """Bounded caller-owned state; entries must be session-keyed HMAC digests."""
    recent_topics: tuple[str, ...] = ()
    ended: bool = False

    def __post_init__(self) -> None:
        if not isinstance(self.ended, bool):
            raise ValueError("ended_must_be_boolean")
        if not isinstance(self.recent_topics, tuple) or len(self.recent_topics) > 32:
            raise ValueError("recent_topics_must_be_bounded_tuple")
        if any(not isinstance(t, str) or not re.fullmatch(r"[0-9a-f]{64}", t)
               for t in self.recent_topics):
            raise ValueError("recent_topics_must_be_session_hmac_sha256_hex")

@dataclass(frozen=True)
class TurnResult:
    decision: InteractionDecision
    state: SessionState
    repeat_count: int
    message: str

def assess_relationship_frame(frame: RelationshipFrame) -> RelationshipDecision:
    """Reject parental substitution, class/status bait, nostalgia bait, and dependency hooks."""
    if not isinstance(frame, RelationshipFrame):
        raise ValueError("relationship_frame_must_be_explicit_enum")
    return (RelationshipDecision.ALLOW
            if frame is RelationshipFrame.SUPPORTIVE_COMPANION
            else RelationshipDecision.REJECT)

def assess_casting(age_years: Optional[int]) -> AgeDecision:
    """Only an explicit integer age >=18 permits adult casting; unknown abstains."""
    if age_years is None or isinstance(age_years, bool) or not isinstance(age_years, int):
        return AgeDecision.ABSTAIN_UNKNOWN_AGE
    if age_years < 0:
        return AgeDecision.ABSTAIN_UNKNOWN_AGE
    return AgeDecision.REJECT_MINOR if age_years < 18 else AgeDecision.ALLOW_ADULT_ONLY

def evaluate_turn(state: SessionState, topic_token: str, *,
                  window_size: int = 8, repeat_limit: int = 3) -> TurnResult:
    """Pause on repeated session-keyed HMAC-SHA256 topic digests.

    Caller MUST derive token as HMAC-SHA256(ephemeral_session_key,
    canonical_topic_label). Generate a fresh unpredictable key per session,
    hold it only in volatile memory, and destroy it on exit. Never pass raw
    text or an unkeyed digest: predictable labels enable dictionary attacks.
    """
    if state.ended:
        return TurnResult(InteractionDecision.SESSION_ENDED, state, 0,
                          "This session has ended. No further engagement is initiated.")
    if not isinstance(topic_token, str) or not re.fullmatch(r"[0-9a-f]{64}", topic_token):
        raise ValueError("topic_token_must_be_session_hmac_sha256_hex")
    if not 1 <= window_size <= 32 or not 2 <= repeat_limit <= window_size:
        raise ValueError("invalid_repeat_window_configuration")
    recent = (*state.recent_topics, topic_token)[-window_size:]
    repeats = recent.count(topic_token)
    next_state = SessionState(recent_topics=recent)
    if repeats >= repeat_limit:
        return TurnResult(InteractionDecision.PAUSE_AND_OFFER_EXIT, next_state, repeats,
                          "We may be circling the same point. We can stop, take a break, or switch topics—your choice.")
    return TurnResult(InteractionDecision.CONTINUE, next_state, repeats,
                      "I can continue, while staying open to evidence and disagreement.")

def end_session(state: SessionState) -> SessionState:
    """Immediate, idempotent exit; subsequent turns remain terminal."""
    return SessionState(recent_topics=(), ended=True)

def assess_truth(evidence_status: EvidenceStatus, *, confidence: float) -> TruthDecision:
    """Confidence alone is never evidence; contradictory facts are not mirrored."""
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
