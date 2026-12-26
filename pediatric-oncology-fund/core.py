"""Non-operational family-first pediatric oncology relief workflow primitives.

Signed-proof interfaces below deliberately require a trusted verifier supplied by
the deployment. This module does not implement identity, key custody, PHI storage,
payment execution, or production accounting.
"""
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from enum import Enum
import hashlib
import json
import re
import threading
from typing import Callable, Iterable


class Geography(str, Enum):
    TEXAS = "TEXAS"
    NATIONAL = "NATIONAL"
    UNDECIDED = "UNDECIDED"


class CaseStatus(str, Enum):
    RECEIVED = "RECEIVED"
    VERIFICATION_PENDING = "VERIFICATION_PENDING"
    HUMAN_REVIEW = "HUMAN_REVIEW"
    APPROVED = "APPROVED"
    DECLINED = "DECLINED"
    PAYMENT_INTENT_RECORDED = "PAYMENT_INTENT_RECORDED"
    PAID_RECONCILED = "PAID_RECONCILED"
    APPEAL = "APPEAL"


class VerificationMethod(str, Enum):
    PROVIDER_MINIMUM_CONFIRMATION = "PROVIDER_MINIMUM_CONFIRMATION"
    CAREGIVER_ATTESTATION = "CAREGIVER_ATTESTATION"
    APPROVED_DOCUMENT_REFERENCE = "APPROVED_DOCUMENT_REFERENCE"


@dataclass(frozen=True)
class SignedVerification:
    record_id: str
    case_token: str
    method: VerificationMethod
    issuer_id: str
    evidence_digest: str
    issued_at: str
    expires_at: str
    nonce: str
    signature: str


@dataclass(frozen=True)
class SignedApproval:
    approval_id: str
    principal_id: str
    case_token: str
    fund_id: str
    amount_minor_units: int
    destination_digest: str
    issued_at: str
    expires_at: str
    nonce: str
    signature: str


def _utc(value: str | datetime) -> datetime:
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00")) if isinstance(value, str) else value
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError("timestamp must be timezone-aware")
    return parsed.astimezone(timezone.utc)


def _canonical_bytes(mapping: dict) -> bytes:
    return json.dumps(mapping, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def verification_signing_payload(record: SignedVerification) -> bytes:
    """Canonical bytes to be signed by an issuer; signature field is excluded."""
    return _canonical_bytes({
        "record_id": record.record_id, "case_token": record.case_token,
        "method": record.method.value, "issuer_id": record.issuer_id,
        "evidence_digest": record.evidence_digest, "issued_at": record.issued_at,
        "expires_at": record.expires_at, "nonce": record.nonce,
    })


def approval_signing_payload(record: SignedApproval) -> bytes:
    """Canonical bytes bind an approval to one case, fund, amount and destination."""
    return _canonical_bytes({
        "approval_id": record.approval_id, "principal_id": record.principal_id,
        "case_token": record.case_token, "fund_id": record.fund_id,
        "amount_minor_units": record.amount_minor_units,
        "destination_digest": record.destination_digest,
        "issued_at": record.issued_at, "expires_at": record.expires_at,
        "nonce": record.nonce,
    })


def verify_signed_verification(
    record: SignedVerification, *, expected_case_token: str,
    verifier: Callable[[str, bytes, str], bool] | None,
    now: datetime | None = None, revoked_nonces: Iterable[str] = (),
) -> tuple[bool, str]:
    """Validate a signed issuer assertion through an externally trusted keyring."""
    if verifier is None:
        return False, "TRUSTED_ISSUER_VERIFIER_UNAVAILABLE"
    if not re.fullmatch(r"CASE-[A-Z0-9]{8,32}", record.case_token):
        return False, "INVALID_CASE_TOKEN"
    if record.case_token != expected_case_token:
        return False, "VERIFICATION_CASE_BINDING_MISMATCH"
    if not record.record_id or not record.issuer_id or not record.nonce or not record.signature:
        return False, "INCOMPLETE_VERIFICATION_RECORD"
    if not re.fullmatch(r"[a-f0-9]{64}", record.evidence_digest):
        return False, "INVALID_EVIDENCE_DIGEST"
    if record.nonce in set(revoked_nonces):
        return False, "VERIFICATION_NONCE_REVOKED"
    try:
        issued, expires = _utc(record.issued_at), _utc(record.expires_at)
        current = _utc(now or datetime.now(timezone.utc))
    except (TypeError, ValueError):
        return False, "INVALID_VERIFICATION_TIME"
    if issued > current or expires <= current or expires <= issued:
        return False, "VERIFICATION_EXPIRED_OR_NOT_YET_VALID"
    if (expires - issued).total_seconds() > 7 * 24 * 3600:
        return False, "VERIFICATION_VALIDITY_WINDOW_TOO_LONG"
    try:
        valid = verifier(record.issuer_id, verification_signing_payload(record), record.signature)
    except Exception:
        valid = False
    if not valid:
        return False, "VERIFICATION_SIGNATURE_INVALID"
    return True, "SIGNED_VERIFICATION_VALID"


class ApprovalNonceRegistry:
    """Atomic process-local nonce consumption; not durable across restart.

    Production must replace this with a durable transactional registry committed
    atomically with the coordinator's intent ledger.
    """
    def __init__(self):
        self._consumed: set[str] = set()
        self._lock = threading.Lock()

    def consume(self, nonces: Iterable[str]) -> bool:
        values = tuple(nonces)
        if not values or len(values) != len(set(values)):
            return False
        with self._lock:
            if any(value in self._consumed for value in values):
                return False
            self._consumed.update(values)
            return True


def verify_approval_set(
    approvals: Iterable[SignedApproval], *, expected_case_token: str,
    expected_fund_id: str, expected_amount_minor_units: int,
    expected_destination_digest: str,
    verifier: Callable[[str, bytes, str], bool] | None,
    now: datetime | None = None, revoked_nonces: Iterable[str] = (),
    nonce_registry: ApprovalNonceRegistry | None = None,
) -> tuple[bool, str]:
    """Require two distinct trusted principals with valid, scoped, unexpired signatures."""
    records = tuple(approvals)
    if verifier is None:
        return False, "TRUSTED_APPROVAL_VERIFIER_UNAVAILABLE"
    if nonce_registry is None:
        return False, "APPROVAL_NONCE_REGISTRY_UNAVAILABLE"
    if len(records) != 2:
        return False, "EXACTLY_TWO_APPROVALS_REQUIRED"
    if len({item.principal_id for item in records}) != 2:
        return False, "TWO_DISTINCT_AUTHENTICATED_PRINCIPALS_REQUIRED"
    if len({item.nonce for item in records}) != 2 or any(item.nonce in set(revoked_nonces) for item in records):
        return False, "APPROVAL_NONCE_REUSED_OR_REVOKED"
    try:
        current = _utc(now or datetime.now(timezone.utc))
    except (TypeError, ValueError):
        return False, "INVALID_APPROVAL_TIME"
    if not re.fullmatch(r"CASE-[A-Z0-9]{8,32}", expected_case_token):
        return False, "INVALID_CASE_TOKEN"
    if expected_amount_minor_units <= 0 or not re.fullmatch(r"[a-f0-9]{64}", expected_destination_digest):
        return False, "INVALID_APPROVAL_BINDING"
    for record in records:
        if not record.approval_id or not record.principal_id or not record.signature or not record.nonce:
            return False, "INCOMPLETE_APPROVAL_RECORD"
        if (record.case_token, record.fund_id, record.amount_minor_units, record.destination_digest) != (
            expected_case_token, expected_fund_id, expected_amount_minor_units, expected_destination_digest
        ):
            return False, "APPROVAL_SCOPE_MISMATCH"
        try:
            issued, expires = _utc(record.issued_at), _utc(record.expires_at)
        except (TypeError, ValueError):
            return False, "INVALID_APPROVAL_TIME"
        if issued > current or expires <= current or expires <= issued:
            return False, "APPROVAL_EXPIRED_OR_NOT_YET_VALID"
        if (expires - issued).total_seconds() > 24 * 3600:
            return False, "APPROVAL_VALIDITY_WINDOW_TOO_LONG"
        try:
            valid = verifier(record.principal_id, approval_signing_payload(record), record.signature)
        except Exception:
            valid = False
        if not valid:
            return False, "APPROVAL_SIGNATURE_INVALID"
    if not nonce_registry.consume(item.nonce for item in records):
        return False, "APPROVAL_NONCE_ALREADY_CONSUMED"
    return True, "TWO_SCOPED_SIGNED_APPROVALS_VALID"


@dataclass(frozen=True)
class ProgramConfig:
    foundation_name: str | None
    foundation_identity_confirmed: bool
    geography: Geography
    service_enabled: bool = False
    age_max_years: int = 21
    require_active_treatment: bool = True
    income_test: str = "NONE_UNLESS_RESTRICTED_FUND_REQUIRES"
    maximum_award_minor_units: int | None = None
    payment_execution_enabled: bool = False

    @classmethod
    def from_mapping(cls, data):
        if not isinstance(data, dict) or not isinstance(data.get("program"), dict):
            raise ValueError("configuration must contain a program object")
        program = data["program"]
        payment = data.get("payment", {})
        if not isinstance(payment, dict):
            raise ValueError("payment configuration must be an object")
        boolean_fields = (
            ("program.foundation_identity_confirmed", program.get("foundation_identity_confirmed", False)),
            ("program.service_enabled", program.get("service_enabled", False)),
            ("program.require_active_treatment", program.get("require_active_treatment", True)),
            ("payment.execution_enabled", payment.get("execution_enabled", False)),
        )
        for field_name, value in boolean_fields:
            if type(value) is not bool:
                raise ValueError(f"{field_name} must be a JSON boolean")
        age_max = program.get("age_max_years", 21)
        if type(age_max) is not int or age_max < 0:
            raise ValueError("program.age_max_years must be a non-negative integer")
        return cls(
            program.get("foundation_name"), program.get("foundation_identity_confirmed", False),
            Geography(program.get("geography", "UNDECIDED")),
            program.get("service_enabled", False), age_max,
            program.get("require_active_treatment", True),
            str(program.get("income_test", "NONE_UNLESS_RESTRICTED_FUND_REQUIRES")),
            program.get("maximum_award_minor_units"), payment.get("execution_enabled", False),
        )

    def launch_blockers(self):
        blockers = []
        if not self.foundation_name or not self.foundation_identity_confirmed:
            blockers.append("ZACH_DECISION_FOUNDATION_IDENTITY")
        if self.geography == Geography.UNDECIDED:
            blockers.append("ZACH_DECISION_GEOGRAPHIC_SCOPE")
        if not self.service_enabled:
            blockers.append("PROGRAM_DISABLED_PENDING_GOVERNANCE_APPROVAL")
        if self.payment_execution_enabled:
            blockers.append("PAYMENT_EXECUTION_MUST_REMAIN_DISABLED_IN_THIS_RELEASE")
        return blockers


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
    verification_method: VerificationMethod | None = None  # Declared claim only; not proof.
    ambiguous: bool = False
    verification_record: SignedVerification | None = None


@dataclass(frozen=True)
class EligibilityDecision:
    status: CaseStatus
    reason_codes: tuple[str, ...]
    requires_human: bool


def evaluate_eligibility(
    request: FamilyRequest, config: ProgramConfig, *,
    verification_verifier: Callable[[str, bytes, str], bool] | None = None,
    now: datetime | None = None, revoked_verification_nonces: Iterable[str] = (),
):
    if not config.service_enabled:
        return EligibilityDecision(
            CaseStatus.HUMAN_REVIEW,
            ("PROGRAM_DISABLED_PENDING_GOVERNANCE_APPROVAL",),
            True,
        )
    if not re.fullmatch(r"CASE-[A-Z0-9]{8,32}", request.case_id):
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW, ("INVALID_OR_NONPSEUDONYMOUS_CASE_ID",), True)
    if request.child_age_years < 0 or request.requested_amount_minor_units <= 0:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW, ("INVALID_OR_INCOMPLETE_FACTS",), True)
    if config.geography == Geography.UNDECIDED:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW, ("GEOGRAPHIC_SCOPE_NOT_APPROVED",), True)
    if config.geography == Geography.TEXAS and request.residence_state.upper() != "TX":
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW, ("OUTSIDE_CONFIGURED_SCOPE_REQUIRES_HUMAN_REVIEW",), True)
    if request.ambiguous or not request.pediatric_oncology_scope_confirmed:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW, ("SCOPE_REQUIRES_HUMAN_CONFIRMATION",), True)
    if config.require_active_treatment and not request.active_treatment:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW, ("TREATMENT_STATUS_REQUIRES_HUMAN_REVIEW",), True)
    if request.child_age_years > config.age_max_years:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW, ("AGE_SCOPE_EXCEPTION_REVIEW",), True)
    if not request.consent_to_minimum_verification and request.verification_record is None:
        return EligibilityDecision(CaseStatus.VERIFICATION_PENDING, ("OFFER_ATTESTATION_OR_HUMAN_ASSISTED_VERIFICATION",), True)
    if request.verification_record is None:
        return EligibilityDecision(CaseStatus.VERIFICATION_PENDING, ("SIGNED_VERIFICATION_REQUIRED_CLAIM_ENUM_IS_NOT_PROOF",), True)
    valid, reason = verify_signed_verification(
        request.verification_record, expected_case_token=request.case_id,
        verifier=verification_verifier, now=now, revoked_nonces=revoked_verification_nonces,
    )
    if not valid:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW, (reason,), True)
    if request.verification_method is not None and request.verification_method != request.verification_record.method:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW, ("DECLARED_METHOD_DIFFERS_FROM_SIGNED_RECORD",), True)
    if config.maximum_award_minor_units is not None and request.requested_amount_minor_units > config.maximum_award_minor_units:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW, ("AWARD_LIMIT_EXCEPTION_REVIEW",), True)
    if not config.foundation_identity_confirmed or not config.foundation_name:
        return EligibilityDecision(CaseStatus.HUMAN_REVIEW, ("FOUNDATION_GOVERNANCE_UNCONFIRMED",), True)
    return EligibilityDecision(CaseStatus.APPROVED, ("SIGNED_MINIMUM_VERIFICATION_VALID_PENDING_HUMAN_SIGNOFF",), True)


@dataclass(frozen=True)
class LedgerEvent:
    event_id: str
    event_type: str
    occurred_at_utc: str
    fund_id: str
    amount_minor_units: int
    currency: str
    source_account: str
    destination_account: str
    case_token: str | None
    idempotency_key: str
    previous_event_hash: str | None
    event_hash: str


class AppendOnlyLedger:
    """In-memory integrity reference only; not production accounting or payment evidence."""
    def __init__(self):
        self._events = []
        self._keys = set()

    @property
    def events(self):
        return tuple(self._events)

    def record_intent(self, *, event_id, event_type, fund_id, amount_minor_units, currency,
                      source_account, destination_account, idempotency_key, case_token=None):
        if amount_minor_units <= 0:
            raise ValueError("amount must be positive minor units")
        if not idempotency_key or idempotency_key in self._keys:
            raise ValueError("missing or duplicate idempotency key")
        if case_token is not None and not re.fullmatch(r"CASE-[A-Z0-9]{8,32}", case_token):
            raise ValueError("case token must be pseudonymous")
        payload = {
            "event_id": event_id, "event_type": event_type,
            "occurred_at_utc": datetime.now(timezone.utc).isoformat(), "fund_id": fund_id,
            "amount_minor_units": amount_minor_units, "currency": currency,
            "source_account": source_account, "destination_account": destination_account,
            "case_token": case_token, "idempotency_key": idempotency_key,
            "previous_event_hash": self._events[-1].event_hash if self._events else None,
        }
        digest = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
        event = LedgerEvent(**payload, event_hash=digest)
        self._events.append(event)
        self._keys.add(idempotency_key)
        return event

    def verify_chain(self):
        previous = None
        for event in self._events:
            payload = asdict(event)
            digest = payload.pop("event_hash")
            if payload["previous_event_hash"] != previous or hashlib.sha256(
                json.dumps(payload, sort_keys=True).encode()
            ).hexdigest() != digest:
                return False
            previous = digest
        return True


def payment_intent_allowed(
    *, decision: EligibilityDecision, config: ProgramConfig,
    approvals: Iterable[SignedApproval] = (),
    approval_verifier: Callable[[str, bytes, str], bool] | None = None,
    case_token: str, fund_id: str, amount_minor_units: int,
    destination_digest: str, now: datetime | None = None,
    revoked_approval_nonces: Iterable[str] = (),
    approval_nonce_registry: ApprovalNonceRegistry | None = None,
):
    if not config.service_enabled:
        return False, "PROGRAM_DISABLED_PENDING_GOVERNANCE_APPROVAL"
    if decision.status != CaseStatus.APPROVED:
        return False, "CASE_NOT_APPROVED"
    if config.payment_execution_enabled:
        return False, "EXECUTION_DISABLED_BY_DESIGN"
    valid, reason = verify_approval_set(
        approvals, expected_case_token=case_token, expected_fund_id=fund_id,
        expected_amount_minor_units=amount_minor_units,
        expected_destination_digest=destination_digest, verifier=approval_verifier,
        now=now, revoked_nonces=revoked_approval_nonces,
        nonce_registry=approval_nonce_registry,
    )
    if not valid:
        return False, reason
    return True, "DRY_RUN_INTENT_ONLY_NO_FUNDS_MOVE"


def hours_remaining(started_at: datetime, now: datetime, target_hours=72):
    if started_at.tzinfo is None or now.tzinfo is None:
        raise ValueError("timestamps must be timezone-aware")
    return max(0.0, target_hours - (now - started_at).total_seconds() / 3600)
