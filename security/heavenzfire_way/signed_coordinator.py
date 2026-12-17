"""Cell-to-cell signed coordinator reference; no arbitrary side effect is executed here."""
from __future__ import annotations
from typing import Any
from security.complete_system_proof.gate import Gate,Evidence,DecisionRecord
from security.complete_system_proof.signed_mode import Decision,DurableReplayStore,compose,sign_decision,SignedDecision
from security.complete_system_proof.gyroid_topology import GyroidTopology
class SignedCellCoordinator:
 def __init__(self,gate:Gate,replay:DurableReplayStore,topology:GyroidTopology,fixture_key:bytes,policy_version:str):
  self.gate,self.replay,self.topology,self.key,self.policy_version=gate,replay,topology,fixture_key,policy_version
 def decide(self,evidence:Any,expected_subject:str,expected_action:str,source_cell:str,target_cell:str)->SignedDecision|DecisionRecord:
  result=self.gate.evaluate(evidence,expected_subject,expected_action)
  if not isinstance(evidence,Evidence) or not isinstance(evidence.payload_sha256,str) or len(evidence.payload_sha256)!=64:
   return DecisionRecord(Decision.ABSTAIN,"signed_coordinator_missing_evidence_binding")
  route,_,route_reason=self.topology.route(source_cell,target_cell,lambda _a,_b:int(result.decision))
  replay=self.replay.consume(evidence.nonce,evidence.sequence,evidence.payload_sha256,target_cell)
  final=compose([int(result.decision),int(route),int(replay)])
  reason=result.reason if final==int(result.decision) else "cell_route_or_replay_"+route_reason
  cell=self.topology.cells.get(target_cell)
  if cell is None:return DecisionRecord(Decision.ABSTAIN,"target_cell_missing")
  try:
   return sign_decision(int(final),reason,evidence,self.key,policy_version=self.policy_version,
      cell_id=target_cell,scale=cell.scale,decided_at=float(evidence.issued_at))
  except Exception:
   return DecisionRecord(Decision.ABSTAIN,"signed_coordinator_envelope_failure",result.evidence_sha256)
