"""Texas-first pediatric assistance decision lane. Payment execution is intentionally absent."""
from __future__ import annotations
from dataclasses import dataclass, asdict
from enum import IntEnum
from pathlib import Path
import hashlib, json, math, os, tempfile, threading, time

class Decision(IntEnum):
    DENY=-1
    ABSTAIN=0
    ALLOW=1

class FAPStatus:
    UNKNOWN="unknown"
    PENDING="pending"
    APPROVED_AVAILABLE="approved_available"
    EXHAUSTED="exhausted"
    VERIFIED_INELIGIBLE="verified_ineligible"

@dataclass(frozen=True)
class PediatricEvidence:
    case_id: str
    nonce: str
    sequence: int
    issued_at: float
    fap_status: str
    fap_determination_verified: bool | None
    eligibility_verified: bool | None
    clinical_urgency_reviewed: bool | None
    guardian_consent_verified: bool | None
    conflict: bool=False
    verified_fraud_or_tampering: bool=False
    provenance: str=""

@dataclass(frozen=True)
class DecisionResult:
    decision: Decision
    reason: str
    evidence_sha256: str | None=None
    ledger_hash: str | None=None

def canonical(value: object) -> bytes:
    return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()

def evidence_digest(e: PediatricEvidence) -> str:
    return hashlib.sha256(canonical(asdict(e))).hexdigest()

def evaluate(e: PediatricEvidence, now: float, attestation_verifier=None, max_age_seconds: float=86400) -> DecisionResult:
    try:
        if not isinstance(e,PediatricEvidence) or not e.case_id or not e.nonce or not e.provenance:
            return DecisionResult(Decision.ABSTAIN,"missing_identity_or_provenance")
        if type(e.sequence) is not int or e.sequence<1 or not math.isfinite(e.issued_at) or not math.isfinite(now):
            return DecisionResult(Decision.ABSTAIN,"malformed_sequence_or_clock")
        if e.issued_at>now or now-e.issued_at>max_age_seconds:
            return DecisionResult(Decision.ABSTAIN,"stale_or_future_evidence")
        if e.verified_fraud_or_tampering is True:
            return DecisionResult(Decision.DENY,"verified_fraud_or_tampering")
        if type(e.conflict) is not bool or e.conflict:
            return DecisionResult(Decision.ABSTAIN,"conflicting_or_malformed_evidence")
        flags=(e.fap_determination_verified,e.eligibility_verified,e.clinical_urgency_reviewed,e.guardian_consent_verified)
        if any(v is not None and type(v) is not bool for v in flags):
            return DecisionResult(Decision.ABSTAIN,"malformed_boolean_evidence")
        if e.guardian_consent_verified is False:
            return DecisionResult(Decision.DENY,"guardian_consent_not_granted")
        if e.guardian_consent_verified is not True:
            return DecisionResult(Decision.ABSTAIN,"guardian_consent_unknown")
        if e.clinical_urgency_reviewed is not True or e.eligibility_verified is not True:
            return DecisionResult(Decision.ABSTAIN,"clinical_or_eligibility_evidence_incomplete")
        # FAP-first: no non-hospital funding may be considered until a verified final FAP disposition.
        if e.fap_status in (FAPStatus.UNKNOWN,FAPStatus.PENDING,FAPStatus.APPROVED_AVAILABLE):
            return DecisionResult(Decision.ABSTAIN,"hospital_fap_not_exhausted_or_final")
        if e.fap_status not in (FAPStatus.EXHAUSTED,FAPStatus.VERIFIED_INELIGIBLE):
            return DecisionResult(Decision.ABSTAIN,"unknown_fap_status")
        if e.fap_determination_verified is not True:
            return DecisionResult(Decision.ABSTAIN,"fap_determination_not_verified")
        if attestation_verifier is None:
            return DecisionResult(Decision.ABSTAIN,"production_attestation_verifier_unavailable")
        try:
            attested=attestation_verifier(e)
        except Exception:
            return DecisionResult(Decision.ABSTAIN,"attestation_verifier_error")
        if attested is not True:
            return DecisionResult(Decision.ABSTAIN,"positive_attestation_not_verified")
        digest=evidence_digest(e)
        return DecisionResult(Decision.ALLOW,"eligible_for_nonpayment_support_review_only",digest)
    except Exception:
        return DecisionResult(Decision.ABSTAIN,"evaluation_error_fail_closed")

class LedgerError(RuntimeError): pass

class DecisionLedger:
    """Local append-only hash-chain ledger; reopening replays nonce and sequence state."""
    def __init__(self,path: str | Path,attestation_verifier=None):
        self.path=Path(path);self.attestation_verifier=attestation_verifier;self.path.parent.mkdir(parents=True,exist_ok=True)
        self._lock=threading.RLock();self._records=[];self._nonces=set();self._sequence=0
        if self.path.exists() and self.path.stat().st_size:
            verified=verify_ledger(self.path)
            if not verified["valid"]: raise LedgerError("ledger_verification_failed")
            for r in verified["records_data"]:
                self._records.append(r);self._nonces.add(r["nonce"]);self._sequence=r["sequence"]
    def append(self,e: PediatricEvidence,result: DecisionResult,decided_at: float) -> DecisionResult:
        with self._lock:
            try:
                # Replay is a verified violation even if the current verifier is unavailable.
                if e.nonce in self._nonces: return DecisionResult(Decision.DENY,"nonce_replay",result.evidence_sha256)
                if e.sequence<=self._sequence: return DecisionResult(Decision.DENY,"sequence_replay",result.evidence_sha256)
                if e.sequence!=self._sequence+1: return DecisionResult(Decision.ABSTAIN,"sequence_gap",result.evidence_sha256)
                validated=evaluate(e,decided_at,self.attestation_verifier)
                if validated.decision is not result.decision or validated.reason!=result.reason:
                    return DecisionResult(Decision.ABSTAIN,"ledger_rejected_unverified_decision",validated.evidence_sha256)
                prior=self._records[-1]["record_hash"] if self._records else "0"*64
                body={"sequence":e.sequence,"nonce":e.nonce,"case_id":e.case_id,
                      "decision":int(result.decision),"reason":result.reason,
                      "evidence_sha256":result.evidence_sha256 or evidence_digest(e),
                      "provenance":e.provenance,"decided_at":decided_at,"previous_hash":prior}
                digest=hashlib.sha256(canonical(body)).hexdigest()
                record={**body,"record_hash":digest}
                line=canonical(record)+b"\n"
                prior_size=self.path.stat().st_size if self.path.exists() else 0
                fd=os.open(self.path,os.O_CREAT|os.O_APPEND|os.O_WRONLY,0o600)
                try:
                    view=memoryview(line)
                    while view:
                        written=os.write(fd,view)
                        if written<=0: raise OSError("short ledger write")
                        view=view[written:]
                    os.fsync(fd)
                except Exception:
                    # Roll back bytes from an uncertain append; no ALLOW escapes this failure.
                    try:
                        os.ftruncate(fd,prior_size)
                        os.fsync(fd)
                    except Exception:
                        pass
                    return DecisionResult(Decision.ABSTAIN,"ledger_durability_uncertain",body["evidence_sha256"])
                finally:
                    os.close(fd)
                self._records.append(record);self._nonces.add(e.nonce);self._sequence=e.sequence
                return DecisionResult(result.decision,result.reason,body["evidence_sha256"],digest)
            except Exception:
                return DecisionResult(Decision.ABSTAIN,"ledger_error_fail_closed",result.evidence_sha256)

def verify_ledger(path: str | Path) -> dict:
    """Independent verifier: recomputes every record without importing the writer."""
    records=[];nonces=set();previous="0"*64;sequence=1
    try:
        for raw in Path(path).read_bytes().splitlines():
            record=json.loads(raw)
            body={k:v for k,v in record.items() if k!="record_hash"}
            expected=hashlib.sha256(canonical(body)).hexdigest()
            if record.get("record_hash")!=expected or body.get("previous_hash")!=previous:
                return {"valid":False,"count":len(records),"records_data":records,"reason":"hash_or_chain_mismatch"}
            nonce=body.get("nonce");digest_value=body.get("evidence_sha256")
            decided_at=body.get("decided_at");decision=body.get("decision")
            if body.get("sequence")!=sequence or not isinstance(nonce,str) or not nonce or nonce in nonces:
                return {"valid":False,"count":len(records),"records_data":records,"reason":"replay_or_sequence"}
            if (type(decision) is not int or decision not in (-1,0,1)
                or not isinstance(body.get("case_id"),str) or not body["case_id"]
                or not isinstance(body.get("reason"),str) or not body["reason"]
                or not isinstance(body.get("provenance"),str) or not body["provenance"]
                or not isinstance(digest_value,str) or len(digest_value)!=64
                or any(ch not in "0123456789abcdef" for ch in digest_value)
                or not isinstance(decided_at,(int,float)) or isinstance(decided_at,bool)
                or not math.isfinite(decided_at)):
                return {"valid":False,"count":len(records),"records_data":records,"reason":"malformed_decision_record"}
            records.append(record);nonces.add(body["nonce"]);previous=expected;sequence+=1
        return {"valid":True,"count":len(records),"records_data":records,"head":previous}
    except Exception:
        return {"valid":False,"count":len(records),"records_data":records,"reason":"verifier_error"}

PAYMENT_ENABLED=False
class PaymentDisabledError(RuntimeError): pass
def execute_payment(*_args,**_kwargs):
    """Permanent fail-closed stub for this draft lane; no payment adapter is wired."""
    raise PaymentDisabledError("payment_disabled_by_build_configuration")

SLA_STAGES=(
    ("intake_validation",4,"Intake coordinator"),
    ("clinical_urgency_review",12,"Clinical reviewer"),
    ("hospital_fap_evidence",36,"Hospital financial-assistance liaison"),
    ("sponsor_eligibility_review",60,"Fiscal-sponsor diligence officer"),
    ("independent_decision_verification",72,"Independent reviewer"),
)
def evaluate_sla(intake_at: float, now: float, completed: set[str] | frozenset[str]) -> dict:
    try:
        if not math.isfinite(intake_at) or not math.isfinite(now) or now<intake_at:
            return {"decision":Decision.ABSTAIN,"reason":"invalid_sla_clock","elapsed_hours":None,"escalation_role":"Operations lead"}
        elapsed=(now-intake_at)/3600
        for stage,hours,owner in SLA_STAGES:
            if stage not in completed and elapsed>=hours:
                return {"decision":Decision.ABSTAIN,"reason":"stage_deadline_breached:"+stage,
                        "elapsed_hours":elapsed,"escalation_role":owner,"overall_breach":elapsed>=72}
        if elapsed>=72 and "independent_decision_verification" not in completed:
            return {"decision":Decision.ABSTAIN,"reason":"72_hour_sla_breached",
                    "elapsed_hours":elapsed,"escalation_role":"Operations lead","overall_breach":True}
        return {"decision":Decision.ABSTAIN,
                "reason":"workflow_incomplete" if len(completed)<len(SLA_STAGES) else "stages_completed_pending_authorization_gate",
                "elapsed_hours":elapsed,"escalation_role":None,"overall_breach":False}
    except Exception:
        return {"decision":Decision.ABSTAIN,"reason":"sla_error_fail_closed","elapsed_hours":None,"escalation_role":"Operations lead"}

def payment_invariant() -> bool:
    return PAYMENT_ENABLED is False and execute_payment is not None
