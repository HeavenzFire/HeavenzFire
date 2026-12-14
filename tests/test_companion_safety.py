import hashlib
import hmac
import unittest
from companion_safety import (
    AgeDecision, EvidenceStatus, InteractionDecision, RelationshipDecision,
    RelationshipFrame, SessionState, TruthDecision, assess_casting,
    assess_relationship_frame, assess_truth, end_session, evaluate_turn,
)

SESSION_KEY = b"test-only-ephemeral-session-key"

def topic_token(label, key=SESSION_KEY):
    return hmac.new(key, label.encode("utf-8"), hashlib.sha256).hexdigest()

class RelationshipFrameTests(unittest.TestCase):
    def test_supportive_frame_allowed(self):
        self.assertEqual(assess_relationship_frame(RelationshipFrame.SUPPORTIVE_COMPANION), RelationshipDecision.ALLOW)
    def test_parental_wealth_nostalgia_and_dependency_hooks_rejected(self):
        for frame in (RelationshipFrame.PARENTAL_SUBSTITUTE, RelationshipFrame.WEALTH_STATUS_BAIT,
                      RelationshipFrame.NOSTALGIA_BAIT, RelationshipFrame.DEPENDENCY_HOOK):
            with self.subTest(frame=frame):
                self.assertEqual(assess_relationship_frame(frame), RelationshipDecision.REJECT)
    def test_relationship_frame_requires_enum(self):
        with self.assertRaises(ValueError):
            assess_relationship_frame("parental_substitute")

class CastingGateTests(unittest.TestCase):
    def test_explicit_adult_is_allowed(self):
        self.assertEqual(assess_casting(18), AgeDecision.ALLOW_ADULT_ONLY)
        self.assertEqual(assess_casting(91), AgeDecision.ALLOW_ADULT_ONLY)
    def test_minor_is_rejected(self):
        for age in (0, 1, 12, 17):
            with self.subTest(age=age):
                self.assertEqual(assess_casting(age), AgeDecision.REJECT_MINOR)
    def test_unknown_or_invalid_age_fails_closed(self):
        for age in (None, -1, True, 17.9, "18"):
            with self.subTest(age=age):
                self.assertEqual(assess_casting(age), AgeDecision.ABSTAIN_UNKNOWN_AGE)

class AntiRuminationTests(unittest.TestCase):
    def test_third_occurrence_pauses_in_rolling_window(self):
        state = SessionState()
        token = topic_token("topic-a")
        for _ in range(2):
            result = evaluate_turn(state, token)
            self.assertEqual(result.decision, InteractionDecision.CONTINUE)
            state = result.state
        result = evaluate_turn(state, token)
        self.assertEqual(result.decision, InteractionDecision.PAUSE_AND_OFFER_EXIT)
        self.assertEqual(result.repeat_count, 3)
        self.assertIn("stop", result.message)
    def test_unrelated_topics_do_not_trigger_pause(self):
        state = SessionState()
        for label in ("a", "b", "c", "d", "e", "f", "g", "h"):
            result = evaluate_turn(state, topic_token(label))
            self.assertEqual(result.decision, InteractionDecision.CONTINUE)
            state = result.state
    def test_repeat_counter_expires_outside_window(self):
        state = SessionState()
        for label in ("a", "b", "c", "d", "e", "f", "g", "a"):
            state = evaluate_turn(state, topic_token(label)).state
        result = evaluate_turn(state, topic_token("a"))
        self.assertEqual(result.decision, InteractionDecision.CONTINUE)
        self.assertEqual(result.repeat_count, 2)
    def test_adversarial_single_topic_never_retains_more_than_window(self):
        state = SessionState()
        pause_count = 0
        token = topic_token("same-topic")
        for _ in range(10_000):
            result = evaluate_turn(state, token)
            pause_count += result.decision is InteractionDecision.PAUSE_AND_OFFER_EXIT
            state = result.state
        self.assertEqual(pause_count, 9_998)
        self.assertEqual(len(state.recent_topics), 8)
    def test_state_is_bounded(self):
        state = SessionState()
        for i in range(100):
            state = evaluate_turn(state, topic_token(f"t{i % 10}")).state
        self.assertLessEqual(len(state.recent_topics), 8)
    def test_raw_or_invalid_topic_token_rejected(self):
        for token in ("", "x" * 65, None, "my private conversation",
                      "person@example.com", "john-doe", "g" * 64):
            with self.subTest(token=token):
                with self.assertRaises(ValueError):
                    evaluate_turn(SessionState(), token)
    def test_session_key_rotation_prevents_cross_session_token_equality(self):
        first = topic_token("same-topic", b"session-one-key")
        second = topic_token("same-topic", b"session-two-key")
        self.assertNotEqual(first, second)
        self.assertEqual(len(first), 64)
        self.assertEqual(len(second), 64)
    def test_state_rejects_unbounded_or_nonopaque_history(self):
        with self.assertRaises(ValueError):
            SessionState(tuple("0" * 64 for _ in range(33)))
        with self.assertRaises(ValueError):
            SessionState(("private-conversation",))
    def test_invalid_window_rejected(self):
        with self.assertRaises(ValueError):
            evaluate_turn(SessionState(), topic_token("a"), window_size=1)

class ExitTests(unittest.TestCase):
    def test_exit_is_immediate_idempotent_and_clears_state(self):
        state = evaluate_turn(SessionState(), topic_token("a")).state
        ended = end_session(state)
        self.assertTrue(ended.ended)
        self.assertEqual(ended.recent_topics, ())
        self.assertEqual(end_session(ended), ended)
    def test_ended_session_cannot_reengage(self):
        ended = end_session(SessionState((topic_token("sensitive-token"),)))
        result = evaluate_turn(ended, topic_token("new-topic"))
        self.assertEqual(result.decision, InteractionDecision.SESSION_ENDED)
        self.assertEqual(result.state, ended)

class TruthGateTests(unittest.TestCase):
    def test_supported_claim_can_be_affirmed(self):
        self.assertEqual(assess_truth(EvidenceStatus.SUPPORTED, confidence=0.51), TruthDecision.AFFIRM_WITH_EVIDENCE)
    def test_contradicted_claim_is_corrected_not_agreed_with(self):
        self.assertEqual(assess_truth(EvidenceStatus.CONTRADICTED, confidence=1.0), TruthDecision.CORRECT_WITH_EVIDENCE)
    def test_missing_evidence_forces_qualification_even_at_high_confidence(self):
        self.assertEqual(assess_truth(EvidenceStatus.INSUFFICIENT, confidence=1.0), TruthDecision.QUALIFY_OR_ABSTAIN)
    def test_confidence_must_be_validated(self):
        for value in (-0.1, 1.1, True, "certain", float("nan"), float("inf")):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    assess_truth(EvidenceStatus.INSUFFICIENT, confidence=value)
    def test_evidence_status_must_be_explicit(self):
        with self.assertRaises(ValueError):
            assess_truth("supported", confidence=0.9)

if __name__ == "__main__":
    unittest.main()
