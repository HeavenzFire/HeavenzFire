"""Reference coordinator: life-first policy, proof gate, durable replay, then outbox."""
from dataclasses import dataclass
from typing import Any
from security.complete_system_proof.gate import Decision, Gate, Evidence, DecisionRecord
from .policy import Decision as LifeDecision, LifeFirstEvidence, evaluate_life_first
from .state import SQLiteReplayStore

@dataclass(frozen=True)
class OutboxRecord:
    command_id: str
    evidence_sha256: str
    decision_hash: str

class CoordinatedGate:
    """Enqueues only exact proof ALLOW after life-first policy also ALLOW."""
    def __init__(self, gate: Gate, store: SQLiteReplayStore):
        self.gate, self.store = gate, store
    def authorize_and_enqueue(self, evidence: Any, expected_subject: str,
                              expected_action: str, command_id: str,
                              life_first: LifeFirstEvidence | None = None) -> DecisionRecord:
        if life_first is None:
            return DecisionRecord(Decision.ABSTAIN, "life_first_evidence_missing")
        life_decision = evaluate_life_first(life_first)
        if life_decision is not LifeDecision.ALLOW:
            mapped = Decision.DENY if life_decision is LifeDecision.DENY else Decision.ABSTAIN
            return DecisionRecord(mapped, "life_first_policy_" + life_decision.name.lower())
        result = self.gate.evaluate(evidence, expected_subject, expected_action)
        if result.decision is not Decision.ALLOW: return result
        if not isinstance(evidence, Evidence) or not result.evidence_sha256 or not result.ledger_head:
            return DecisionRecord(Decision.ABSTAIN, "unbound_gate_result")
        try:
            decision_hash = self.store.consume(evidence.nonce, evidence.sequence, result.evidence_sha256)
            self.store.enqueue(command_id, result.evidence_sha256, decision_hash)
        except Exception:
            return DecisionRecord(Decision.ABSTAIN, "durable_replay_or_outbox_failure",
                                  result.evidence_sha256, result.ledger_head)
        return result
