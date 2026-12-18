"""Non-operational family-first pediatric oncology relief workflow primitives."""
from dataclasses import dataclass
from datetime import datetime, timezone
from enum import Enum
import hashlib, json, re
from typing import Iterable

class Geography(str, Enum):
    TEXAS="TEXAS"; NATIONAL="NATIONAL"; UNDECIDED="UNDECIDED"
class CaseStatus(str, Enum):
    RECEIVED="RECEIVED"; VERIFICATION_PENDING="VERIFICATION_PENDING"; HUMAN_REVIEW="HUMAN_REVIEW"
    APPROVED="APPROVED"; DECLINED="DECLINED"; PAYMENT_INTENT_RECORDED="PAYMENT_INTENT_RECORDED"
    PAID_RECONCILED="PAID_RECONCILED"; APPEAL="APPEAL"
class VerificationMethod(str, Enum):
    PROVIDER_MINIMUM_CONFIRMATION="PROVIDER_MINIMUM_CONFIRMATION"
    CAREGIVER_ATTESTATION="CAREGIVER_ATTESTATION"
    APPROVED_DOCUMENT_REFERENCE="APPROVED_DOCUMENT_REFERENCE"

@dataclass(frozen=True)
class ProgramConfig:
    foundation_name: str|None
    foundation_identity_confirmed: bool
    geography: Geography
    service_enabled: bool=False
    age_max_years: int=21
    require_active_treatment: bool=True
    income_test: str="NONE_UNLESS_RESTRICTED_FUND_REQUIRES"
    maximum_award_minor_units: int|None=None
    payment_execution_enabled: bool=False
    @classmethod
    def from_mapping(cls, data):
        p=data["program"]; pay=data.get("payment",{})
        return cls(p.get("foundation_name"),bool(p.get("foundation_identity_confirmed")),
          Geography(p.get("geography","UNDECIDED")),bool(p.get("service_enabled",False)),
          int(p.get("age_max_years",21)),bool(p.get("require_active_treatment",True)),
          str(p.get("income_test","NONE_UNLESS_RESTRICTED_FUND_REQUIRES")),
          p.get("maximum_award_minor_units"),bool(pay.get("execution_enabled",False)))
    def launch_blockers(self):
        b=[]
        if not self.foundation_name or not self.foundation_identity_confirmed: b.append("ZACH_DECISION_FOUNDATION_IDENTITY")
        if self.geography==Geography.UNDECIDED: b.append("ZACH_DECISION_GEOGRAPHIC_SCOPE")
        if not self.service_enabled: b.append("PROGRAM_DISABLED_PENDING_GOVERNANCE_APPROVAL")
        if self.payment_execution_enabled: b.append("PAYMENT_EXECUTION_MUST_REMAIN_DISABLED_IN_THIS_RELEASE")
        return b

@dataclass(frozen=True)
class FamilyRequest:
    # Pseudonymous minimum facts only; never include names, contact details or medical records.
    case_id: str
    child_age_years: int
    residence_state: str
    pediatric_oncology_scope_confirmed: bool
    active_treatment: bool
    requested_amount_minor_units: int
    need_category: str
    consent_to_minimum_verification: bool
    verification_method: VerificationMethod|None=None
    ambiguous: bool=False

@dataclass(frozen=True)
class EligibilityDecision:
    status: CaseStatus
    reason_codes: tuple[str,...]
    requires_human: bool

def evaluate_eligibility(r: FamilyRequest, c: ProgramConfig):
    if not re.fullmatch(r"CASE-[A-Z0-9]{8,32}",r.case_id):
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW,("INVALID_OR_NONPSEUDONYMOUS_CASE_ID",),True)
    if r.child_age_years<0 or r.requested_amount_minor_units<=0:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW,("INVALID_OR_INCOMPLETE_FACTS",),True)
    if c.geography==Geography.UNDECIDED:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW,("GEOGRAPHIC_SCOPE_NOT_APPROVED",),True)
    if c.geography==Geography.TEXAS and r.residence_state.upper()!="TX":
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW,("OUTSIDE_CONFIGURED_SCOPE_REQUIRES_HUMAN_REVIEW",),True)
    if r.ambiguous or not r.pediatric_oncology_scope_confirmed:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW,("SCOPE_REQUIRES_HUMAN_CONFIRMATION",),True)
    if c.require_active_treatment and not r.active_treatment:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW,("TREATMENT_STATUS_REQUIRES_HUMAN_REVIEW",),True)
    if r.child_age_years>c.age_max_years:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW,("AGE_SCOPE_EXCEPTION_REVIEW",),True)
    if not r.consent_to_minimum_verification and r.verification_method is None:
        return EligibilityDecision(CaseStatus.VERIFICATION_PENDING,("OFFER_ATTESTATION_OR_HUMAN_ASSISTED_VERIFICATION",),True)
    if r.verification_method is None:
        return EligibilityDecision(CaseStatus.VERIFICATION_PENDING,("MINIMUM_VERIFICATION_NOT_COMPLETED",),True)
    if c.maximum_award_minor_units is not None and r.requested_amount_minor_units>c.maximum_award_minor_units:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW,("AWARD_LIMIT_EXCEPTION_REVIEW",),True)
    if not c.foundation_identity_confirmed or not c.foundation_name:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW,("FOUNDATION_GOVERNANCE_UNCONFIRMED",),True)
    return EligibilityDecision(CaseStatus.APPROVED,("PUBLISHED_RULES_MATCH_PENDING_HUMAN_SIGNOFF",),True)

@dataclass(frozen=True)
class LedgerEvent:
    event_id: str; event_type: str; occurred_at_utc: str; fund_id: str
    amount_minor_units: int; currency: str; source_account: str; destination_account: str
    case_token: str|None; idempotency_key: str; previous_event_hash: str|None; event_hash: str

class AppendOnlyLedger:
    """In-memory integrity reference only; not production accounting or payment evidence."""
    def __init__(self): self._events=[]; self._keys=set()
    @property
    def events(self): return tuple(self._events)
    def record_intent(self, *, event_id,event_type,fund_id,amount_minor_units,currency,
                      source_account,destination_account,idempotency_key,case_token=None):
        if amount_minor_units<=0: raise ValueError("amount must be positive minor units")
        if not idempotency_key or idempotency_key in self._keys: raise ValueError("missing or duplicate idempotency key")
        if case_token is not None and not re.fullmatch(r"CASE-[A-Z0-9]{8,32}",case_token):
            raise ValueError("case token must be pseudonymous")
        payload={"event_id":event_id,"event_type":event_type,"occurred_at_utc":datetime.now(timezone.utc).isoformat(),
          "fund_id":fund_id,"amount_minor_units":amount_minor_units,"currency":currency,
          "source_account":source_account,"destination_account":destination_account,"case_token":case_token,
          "idempotency_key":idempotency_key,"previous_event_hash":self._events[-1].event_hash if self._events else None}
        digest=hashlib.sha256(json.dumps(payload,sort_keys=True).encode()).hexdigest()
        from dataclasses import asdict
        event=LedgerEvent(**payload,event_hash=digest); self._events.append(event); self._keys.add(idempotency_key)
        return event
    def verify_chain(self):
        from dataclasses import asdict
        previous=None
        for event in self._events:
            payload=asdict(event); digest=payload.pop("event_hash")
            if payload["previous_event_hash"]!=previous or hashlib.sha256(json.dumps(payload,sort_keys=True).encode()).hexdigest()!=digest:
                return False
            previous=digest
        return True

def payment_intent_allowed(*,decision,config,approver_roles:Iterable[str]):
    if decision.status!=CaseStatus.APPROVED: return False,"CASE_NOT_APPROVED"
    if len(set(approver_roles))<2: return False,"TWO_DISTINCT_APPROVERS_REQUIRED"
    if config.payment_execution_enabled: return False,"EXECUTION_DISABLED_BY_DESIGN"
    return True,"DRY_RUN_INTENT_ONLY_NO_FUNDS_MOVE"

def hours_remaining(started_at:datetime,now:datetime,target_hours=72):
    if started_at.tzinfo is None or now.tzinfo is None: raise ValueError("timestamps must be timezone-aware")
    return max(0.0,target_hours-(now-started_at).total_seconds()/3600)
