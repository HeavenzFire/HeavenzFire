"""Gated side-effect contract: adapters must enforce atomic idempotency themselves."""
from __future__ import annotations
from typing import Protocol, Any
from security.complete_system_proof.gate import Decision
from .coordinator import CoordinatedGate
from .policy import LifeFirstEvidence
from .state import SQLiteReplayStore
class AtomicEffectAdapter(Protocol):
    def apply_once(self, *, command_id: str, evidence_sha256: str, decision_hash: str, operation: Any) -> Any:
        """Atomically bind idempotency key, evidence digest, decision hash and effect; uncertain outcomes raise."""
        ...
class GatedExecutor:
    """Reference adapter boundary; not a production effect implementation."""
    def __init__(self, coordinator: CoordinatedGate, store: SQLiteReplayStore):
        self.coordinator,self.store=coordinator,store
    def execute(self,evidence:Any,expected_subject:str,expected_action:str,command_id:str,
                life_first:LifeFirstEvidence,adapter:AtomicEffectAdapter,operation:Any)->tuple[int,Any|None,str]:
        result=self.coordinator.authorize_and_enqueue(evidence,expected_subject,expected_action,command_id,life_first)
        if result.decision is not Decision.ALLOW:return int(result.decision),None,result.reason
        if not result.evidence_sha256 or not result.ledger_head:return int(Decision.ABSTAIN),None,"missing_effect_binding"
        try:
            if not self.store.claim(command_id,result.evidence_sha256,result.ledger_head):
                return int(Decision.DENY),None,"outbox_claim_replay_or_mismatch"
            value=adapter.apply_once(command_id=command_id,evidence_sha256=result.evidence_sha256,
                decision_hash=result.ledger_head,operation=operation)
            return int(Decision.ALLOW),value,"effect_adapter_confirmed_commit"
        except Exception:return int(Decision.ABSTAIN),None,"effect_outcome_uncertain_fail_closed"
