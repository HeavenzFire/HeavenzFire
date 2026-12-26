"""Synthetic-only, append-only resource accountability reference model.

This module records a resource lifecycle; it is not a bank ledger, payment
processor, legal/compliance control, or proof that a family received funds.
No external I/O, patient data, credentials, or payment execution is supported.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from enum import Enum
import hashlib
import json
import re
from typing import Iterable


CASE_TOKEN = re.compile(r"CASE-[A-Z0-9]{8,32}\\Z")
FUND_ID = re.compile(r"FUND-[A-Z0-9-]{2,32}\\Z")
ACTOR_ID = re.compile(r"ACTOR-[A-Z0-9-]{2,32}\\Z")
ALLOCATION_ID = re.compile(r"ALLOC-[A-Z0-9-]{2,32}\\Z")
DIGEST_REF = re.compile(r"sha256:[a-f0-9]{64}\\Z")


class EventType(str, Enum):
    FUND_RESTRICTION_RECORDED = "FUND_RESTRICTION_RECORDED"
    FUND_RECEIVED = "FUND_RECEIVED"
    ALLOCATION_APPROVED = "ALLOCATION_APPROVED"
    ALLOCATION_RELEASED = "ALLOCATION_RELEASED"
    PAYMENT_INTENT_CREATED = "PAYMENT_INTENT_CREATED"
    PAYMENT_INITIATED = "PAYMENT_INITIATED"
    SETTLEMENT_CONFIRMED = "SETTLEMENT_CONFIRMED"
    FAMILY_RECEIPT_CONFIRMED = "FAMILY_RECEIPT_CONFIRMED"


@dataclass(frozen=True)
class ResourceEvent:
    schema_version: int
    event_id: str
    event_type: str
    occurred_at_utc: str
    actor_id: str
    fund_id: str
    currency: str
    amount_minor_units: int | None
    purpose_code: str
    case_token: str | None
    allocation_id: str | None
    idempotency_key: str
    evidence_ref: str | None
    previous_event_hash: str | None
    event_hash: str


def _canonical(value: dict) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def _utc(value: str) -> datetime:
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError("occurred_at_utc must include a timezone")
    normalized = parsed.astimezone(timezone.utc)
    if normalized.isoformat() != value.replace("Z", "+00:00"):
        # Accept equivalent offsets, but persist canonical UTC.
        return normalized
    return normalized


def _event_hash(event_fields: dict) -> str:
    return hashlib.sha256(_canonical(event_fields)).hexdigest()


class ResourceLedger:
    """In-memory synthetic ledger. Rebuilds its projection on every append."""

    def __init__(self) -> None:
        self._events: list[ResourceEvent] = []
        self._idempotency_keys: set[str] = set()

    @property
    def events(self) -> tuple[ResourceEvent, ...]:
        return tuple(self._events)

    def append(
        self,
        *,
        event_id: str,
        event_type: EventType | str,
        actor_id: str,
        fund_id: str,
        currency: str,
        purpose_code: str,
        idempotency_key: str,
        occurred_at_utc: str,
        amount_minor_units: int | None = None,
        case_token: str | None = None,
        allocation_id: str | None = None,
        evidence_ref: str | None = None,
    ) -> ResourceEvent:
        try:
            kind = EventType(event_type)
        except ValueError as exc:
            raise ValueError("unsupported event type") from exc
        if not event_id or len(event_id) > 80:
            raise ValueError("event_id must be non-empty and bounded")
        if not ACTOR_ID.fullmatch(actor_id):
            raise ValueError("actor_id must be a pseudonymous actor token")
        if not FUND_ID.fullmatch(fund_id):
            raise ValueError("fund_id has invalid format")
        if not re.fullmatch(r"[A-Z]{3}", currency):
            raise ValueError("currency must be a three-letter uppercase code")
        if not re.fullmatch(r"[A-Z][A-Z0-9_]{1,47}", purpose_code):
            raise ValueError("purpose_code has invalid format")
        if not idempotency_key or len(idempotency_key) > 128:
            raise ValueError("idempotency_key must be non-empty and bounded")
        if idempotency_key in self._idempotency_keys:
            raise ValueError("duplicate idempotency key")
        normalized_time = _utc(occurred_at_utc).isoformat().replace("+00:00", "Z")
        if kind == EventType.FUND_RESTRICTION_RECORDED:
            if amount_minor_units is not None or case_token is not None or allocation_id is not None:
                raise ValueError("restriction event cannot carry amount, case, or allocation")
        else:
            if type(amount_minor_units) is not int or amount_minor_units <= 0:
                raise ValueError("money events require positive integer minor units")
        if case_token is not None and not CASE_TOKEN.fullmatch(case_token):
            raise ValueError("case_token must be pseudonymous")
        if allocation_id is not None and not ALLOCATION_ID.fullmatch(allocation_id):
            raise ValueError("allocation_id has invalid format")
        if kind in {
            EventType.ALLOCATION_APPROVED, EventType.ALLOCATION_RELEASED,
            EventType.PAYMENT_INTENT_CREATED, EventType.PAYMENT_INITIATED,
            EventType.SETTLEMENT_CONFIRMED, EventType.FAMILY_RECEIPT_CONFIRMED,
        } and (case_token is None or allocation_id is None):
            raise ValueError("allocation lifecycle events require case and allocation tokens")
        if evidence_ref is not None and not DIGEST_REF.fullmatch(evidence_ref):
            raise ValueError("evidence_ref must be an opaque SHA-256 reference")

        fields = {
            "schema_version": 1,
            "event_id": event_id,
            "event_type": kind.value,
            "occurred_at_utc": normalized_time,
            "actor_id": actor_id,
            "fund_id": fund_id,
            "currency": currency,
            "amount_minor_units": amount_minor_units,
            "purpose_code": purpose_code,
            "case_token": case_token,
            "allocation_id": allocation_id,
            "idempotency_key": idempotency_key,
            "evidence_ref": evidence_ref,
            "previous_event_hash": self._events[-1].event_hash if self._events else None,
        }
        event = ResourceEvent(**fields, event_hash=_event_hash(fields))
        candidate = [*self._events, event]
        self._replay(candidate)  # Validate before mutating the ledger.
        self._events.append(event)
        self._idempotency_keys.add(idempotency_key)
        return event

    @staticmethod
    def _replay(events: Iterable[ResourceEvent]) -> dict:
        restrictions: dict[str, tuple[str, str]] = {}
        balances: dict[str, int] = {}
        allocations: dict[str, dict] = {}
        idempotency: set[str] = set()
        previous_hash = None
        previous_time = None
        for event in events:
            fields = asdict(event)
            digest = fields.pop("event_hash")
            if event.schema_version != 1 or event.previous_event_hash != previous_hash:
                raise ValueError("event chain continuity or schema failure")
            if _event_hash(fields) != digest:
                raise ValueError("event hash mismatch")
            if event.idempotency_key in idempotency:
                raise ValueError("duplicate idempotency key in history")
            moment = _utc(event.occurred_at_utc)
            if previous_time is not None and moment < previous_time:
                raise ValueError("event timestamps must be non-decreasing")
            previous_time = moment
            idempotency.add(event.idempotency_key)
            kind = EventType(event.event_type)

            if kind == EventType.FUND_RESTRICTION_RECORDED:
                if event.fund_id in restrictions:
                    raise ValueError("fund restriction is immutable and may be recorded once")
                restrictions[event.fund_id] = (event.purpose_code, event.currency)
                balances[event.fund_id] = 0
                previous_hash = digest
                continue

            if event.fund_id not in restrictions:
                raise ValueError("fund must have a recorded restriction before money events")
            restricted_purpose, currency = restrictions[event.fund_id]
            if event.purpose_code != restricted_purpose or event.currency != currency:
                raise ValueError("event violates fund purpose or currency restriction")
            amount = event.amount_minor_units
            if type(amount) is not int or amount <= 0:
                raise ValueError("money event amount must be positive integer minor units")

            if kind == EventType.FUND_RECEIVED:
                if event.case_token is not None or event.allocation_id is not None:
                    raise ValueError("fund receipt cannot be bound to a family allocation")
                balances[event.fund_id] += amount
            elif kind == EventType.ALLOCATION_APPROVED:
                if event.allocation_id in allocations:
                    raise ValueError("allocation_id already exists")
                if balances[event.fund_id] < amount:
                    raise ValueError("allocation exceeds available restricted balance")
                balances[event.fund_id] -= amount
                allocations[event.allocation_id] = {
                    "fund_id": event.fund_id, "case_token": event.case_token,
                    "amount": amount, "purpose_code": event.purpose_code,
                    "status": "APPROVED",
                }
            else:
                allocation = allocations.get(event.allocation_id)
                if not allocation or allocation["fund_id"] != event.fund_id:
                    raise ValueError("unknown allocation or fund mismatch")
                if allocation["case_token"] != event.case_token or allocation["amount"] != amount:
                    raise ValueError("allocation lifecycle scope mismatch")
                status = allocation["status"]
                transitions = {
                    EventType.ALLOCATION_RELEASED: ("APPROVED", "RELEASED"),
                    EventType.PAYMENT_INTENT_CREATED: ("APPROVED", "INTENT"),
                    EventType.PAYMENT_INITIATED: ("INTENT", "INITIATED"),
                    EventType.SETTLEMENT_CONFIRMED: ("INITIATED", "SETTLED"),
                    EventType.FAMILY_RECEIPT_CONFIRMED: ("SETTLED", "RECEIPT_CONFIRMED"),
                }
                expected = transitions.get(kind)
                if expected is None or status != expected[0]:
                    raise ValueError("invalid allocation lifecycle transition")
                allocation["status"] = expected[1]
                if kind == EventType.ALLOCATION_RELEASED:
                    balances[event.fund_id] += amount
            previous_hash = digest
        return {"restrictions": restrictions, "balances": balances, "allocations": allocations}

    def verify(self) -> bool:
        try:
            self._replay(self._events)
            return True
        except (TypeError, ValueError, KeyError):
            return False

    def reconciliation(self, fund_id: str) -> dict:
        state = self._replay(self._events)
        if fund_id not in state["restrictions"]:
            raise KeyError("unknown fund")
        allocations = [a for a in state["allocations"].values() if a["fund_id"] == fund_id]
        totals = {status: 0 for status in ("APPROVED", "INTENT", "INITIATED", "SETTLED", "RECEIPT_CONFIRMED", "RELEASED")}
        for allocation in allocations:
            totals[allocation["status"]] += allocation["amount"]
        received = sum(
            e.amount_minor_units for e in self._events
            if e.fund_id == fund_id and e.event_type == EventType.FUND_RECEIVED.value
        )
        allocated = sum(a["amount"] for a in allocations if a["status"] != "RELEASED")
        released = totals["RELEASED"]
        return {
            "fund_id": fund_id,
            "currency": state["restrictions"][fund_id][1],
            "received_minor_units": received,
            "available_minor_units": state["balances"][fund_id],
            "net_allocated_minor_units": allocated,
            "released_minor_units": released,
            "approved_minor_units": totals["APPROVED"],
            "payment_intent_minor_units": totals["INTENT"],
            "initiated_minor_units": totals["INITIATED"],
            "settled_minor_units": totals["SETTLED"],
            "family_receipt_confirmed_minor_units": totals["RECEIPT_CONFIRMED"],
            "unresolved_allocation_count": sum(1 for a in allocations if a["status"] not in ("RECEIPT_CONFIRMED", "RELEASED")),
            "ledger_verified": self.verify(),
            "settlement_and_family_receipt_are_recorded_claims_not_external_proof": True,
        }
