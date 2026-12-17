"""Adapter routing pediatric decisions through the shared Gate and signed mode."""
from dataclasses import asdict
import hashlib,json
from .workflow import PediatricEvidence,evaluate
from security.complete_system_proof.gate import Evidence,Gate
from security.complete_system_proof.signed_mode import Decision,DurableReplayStore,sign_decision
def evaluate_pediatric_shared(e:PediatricEvidence,now:float,gate:Gate,replay:DurableReplayStore,signing_key:bytes,cell_id:str,scale:int=2,policy_attestation_verifier=None,policy_version:str="pediatric-fap-v1"):
 policy=evaluate(e,now,policy_attestation_verifier);payload=asdict(e)
 raw=json.dumps(payload,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode();digest=hashlib.sha256(raw).hexdigest()
 mapped=Evidence("1.0","pediatric:"+e.case_id,"nonpayment_support_review",payload,digest,e.nonce,e.sequence,e.issued_at,e.issued_at+86400.0,e.provenance,verified_violation=(e.verified_fraud_or_tampering is True),conflict=(policy.decision.value==0),verified_policy_denial=(policy.decision.value==-1 and e.verified_fraud_or_tampering is not True))
 result=gate.evaluate(mapped,"pediatric:"+e.case_id,"nonpayment_support_review")
 replay_decision=replay.consume(mapped.nonce,mapped.sequence,mapped.payload_sha256,cell_id)
 final=result.decision;reason=result.reason
 if replay_decision is not Decision.ALLOW:
  final=Decision.DENY if replay_decision is Decision.DENY else Decision.ABSTAIN;reason="signed_replay_"+reason
 return sign_decision(int(final),reason,mapped,signing_key,policy_version=policy_version,cell_id=cell_id,scale=scale,decided_at=now)
