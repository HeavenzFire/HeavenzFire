"""Evidence-first war/defense spending audit primitives; Python stdlib only."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timezone
from enum import IntEnum
from hashlib import sha256
from pathlib import Path
from typing import Any, Iterable
import json
import re
from urllib.parse import urlparse

GENESIS = "0" * 64
EVENT_TYPES = {"appropriation", "authorization", "contract", "modification", "outlay",
               "recipient", "district_benefit", "outcome"}


class Gate(IntEnum):
    FAIL = -1
    HOLD = 0
    PASS = 1


@dataclass(frozen=True)
class GateResult:
    state: Gate
    code: str
    reasons: tuple[str, ...] = ()

    def as_dict(self) -> dict[str, Any]:
        return {"state": int(self.state), "label": self.state.name, "code": self.code,
                "reasons": list(self.reasons)}


def _canonical(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False, allow_nan=False)


def _source_is_valid(source: Any) -> bool:
    if not isinstance(source, dict):
        return False
    parsed = urlparse(source.get("url") or "")
    published = source.get("published_at")
    return (parsed.scheme in {"https", "http"} and bool(parsed.netloc)
            and isinstance(published, str) and bool(published.strip()))


class AuditLedger:
    """Single-writer append-only JSONL ledger with a SHA-256 hash chain.

    Hash chaining is tamper-evident, not tamper-proof. Independently anchor
    exported head hashes to defend against whole-file rewrite/re-hash attacks.
    """

    def __init__(self, path: str | Path):
        self.path = Path(path)

    def records(self) -> list[dict[str, Any]]:
        if not self.path.exists():
            return []
        records = []
        with self.path.open(encoding="utf-8") as stream:
            for line_no, line in enumerate(stream, 1):
                if not line.strip():
                    continue
                try:
                    records.append(json.loads(line))
                except json.JSONDecodeError as exc:
                    raise ValueError(f"invalid_json_line_{line_no}") from exc
        return records

    def append(self, event: dict[str, Any], *, recorded_at: str | None = None) -> dict[str, Any]:
        if not isinstance(event, dict):
            raise ValueError("event_must_be_object")
        if event.get("event_type") not in EVENT_TYPES:
            raise ValueError("unsupported_event_type")
        if event.get("event_type") == "authorization":
            try:
                date.fromisoformat(event.get("expires_on", ""))
            except (TypeError, ValueError) as exc:
                raise ValueError("authorization_expiry_date_required") from exc
        if not _source_is_valid(event.get("source")):
            raise ValueError("source_url_and_published_at_required")
        normalized = json.loads(_canonical(event))
        previous_records = self.records()
        previous_hash = previous_records[-1]["record_hash"] if previous_records else GENESIS
        body = {"sequence": len(previous_records) + 1, "previous_hash": previous_hash,
                "recorded_at": recorded_at or datetime.now(timezone.utc).isoformat(),
                "event": normalized}
        digest = sha256(_canonical(body).encode("utf-8")).hexdigest()
        record = {**body, "record_hash": digest}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("a", encoding="utf-8", newline="\n") as stream:
            stream.write(_canonical(record) + "\n")
            stream.flush()
        return record

    def verify(self) -> GateResult:
        previous = GENESIS
        try:
            records = self.records()
            for index, record in enumerate(records, 1):
                if record.get("sequence") != index:
                    return GateResult(Gate.FAIL, "LEDGER_SEQUENCE_INVALID",
                                      (f"expected_sequence_{index}",))
                if record.get("previous_hash") != previous:
                    return GateResult(Gate.FAIL, "LEDGER_CHAIN_BROKEN",
                                      (f"previous_hash_mismatch_at_{index}",))
                if not _source_is_valid(record.get("event", {}).get("source")):
                    return GateResult(Gate.FAIL, "LEDGER_SOURCE_MISSING",
                                      (f"source_missing_at_{index}",))
                body = {k: record[k] for k in ("sequence", "previous_hash", "recorded_at", "event")}
                expected = sha256(_canonical(body).encode("utf-8")).hexdigest()
                if record.get("record_hash") != expected:
                    return GateResult(Gate.FAIL, "LEDGER_HASH_MISMATCH",
                                      (f"record_hash_mismatch_at_{index}",))
                previous = expected
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            return GateResult(Gate.FAIL, "LEDGER_MALFORMED", (str(exc),))
        return GateResult(Gate.PASS, "LEDGER_VALID",
                          (f"verified_records_{len(records)}", f"head_hash_{previous}"))


def sunset_gate(expiry_date: str, *, as_of: str | None = None,
                renewal_evidence: Iterable[dict[str, Any]] = (),
                warning_days: int = 180) -> GateResult:
    """Default-to-expire sunset decision; renewal needs dated, sourced evidence."""
    try:
        expiry = date.fromisoformat(expiry_date)
        today = date.fromisoformat(as_of) if as_of else datetime.now(timezone.utc).date()
    except (TypeError, ValueError):
        return GateResult(Gate.HOLD, "SUNSET_DATE_INVALID", ("valid_ISO_date_required",))
    days_left = (expiry - today).days
    evidence = list(renewal_evidence)
    valid = [item for item in evidence if _source_is_valid(item.get("source"))
             and item.get("finding") and item.get("measured_at")]
    if days_left < 0:
        if valid:
            return GateResult(Gate.HOLD, "EXPIRED_RENEWAL_REVIEW_REQUIRED",
                              ("authorization_expired", "human_reauthorization_required",
                               "renewal_evidence_does_not_auto_extend_authority"))
        return GateResult(Gate.FAIL, "EXPIRED_DEFAULT_TO_EXPIRE",
                          ("authorization_expired", "no_valid_renewal_evidence"))
    if days_left == 0:
        return GateResult(Gate.HOLD if valid else Gate.FAIL,
                          "EXPIRES_TODAY_RENEWAL_REVIEW" if valid else "EXPIRES_TODAY_DEFAULT_TO_EXPIRE",
                          ("human_reauthorization_required",))
    if days_left <= warning_days:
        if not valid:
            return GateResult(Gate.HOLD, "SUNSET_APPROACHING_EVIDENCE_MISSING",
                              ("renewal_case_missing", "independent_outcome_evaluation_missing"))
        return GateResult(Gate.HOLD, "SUNSET_APPROACHING_REVIEW",
                          (f"days_until_expiry_{days_left}", "renewal_requires_human_decision"))
    return GateResult(Gate.PASS, "SUNSET_NOT_YET_DUE", (f"days_until_expiry_{days_left}",))


def evaluate_gate(*, required: dict[str, Any], evidence: dict[str, Any]) -> GateResult:
    """Generic ternary gate: missing evidence is HOLD; proven contradiction is FAIL."""
    missing = tuple(sorted(key for key in required if key not in evidence or evidence[key] is None))
    if missing:
        return GateResult(Gate.HOLD, "EVIDENCE_INCOMPLETE",
                          tuple(f"missing_{key}" for key in missing))
    mismatches = tuple(sorted(key for key, expected in required.items()
                               if evidence.get(key) != expected))
    if mismatches:
        return GateResult(Gate.FAIL, "EVIDENCE_CONTRADICTS_REQUIREMENT",
                          tuple(f"mismatch_{key}" for key in mismatches))
    return GateResult(Gate.PASS, "EVIDENCE_MATCHES_REQUIREMENTS")


def claims_guard(claim: dict[str, Any]) -> GateResult:
    """Reject unsupported claims; figures require source, date, scope and uncertainty."""
    allowed = {"verified_fact", "estimate", "scenario", "opinion"}
    kind = claim.get("kind")
    if kind not in allowed:
        return GateResult(Gate.FAIL, "CLAIM_KIND_INVALID", ("kind_must_be_explicit",))
    text = str(claim.get("text", ""))
    numeric = bool(re.search(r"\d", text))
    has_source = _source_is_valid(claim.get("source"))
    missing = [field for field in ("as_of", "scope", "uncertainty") if not claim.get(field)]
    if numeric and not has_source:
        return GateResult(Gate.FAIL, "NUMERIC_CLAIM_UNCITED",
                          ("numeric_claim_requires_cited_source",))
    if kind in {"verified_fact", "estimate"} and not has_source:
        return GateResult(Gate.FAIL, "CLAIM_UNCITED", ("source_url_and_published_at_required",))
    if missing:
        return GateResult(Gate.HOLD, "CLAIM_CONTEXT_INCOMPLETE",
                          tuple(f"missing_{field}" for field in missing))
    if kind == "verified_fact" and claim.get("uncertainty") not in {"low", "documented"}:
        return GateResult(Gate.HOLD, "FACT_CERTAINTY_OVERSTATED",
                          ("verified_fact_requires_low_or_documented_uncertainty",))
    return GateResult(Gate.PASS, "CLAIM_GUARDED",
                      (f"classification_{kind}", "source_and_scope_present"))


def incentive_signals(records: Iterable[dict[str, Any]], *,
                      concentration_threshold: float = 0.5,
                      district_spread_minimum: int = 3) -> list[dict[str, str]]:
    """Return review signals, never findings of misconduct."""
    items = list(records)
    flags: list[dict[str, str]] = []
    for item in items:
        if not _source_is_valid(item.get("source")):
            flags.append({"signal": "SIGNAL_INPUT_UNSOURCED",
                          "subject": str(item.get("program_id", "unknown")),
                          "meaning": "pattern input lacks a dated source; do not interpret until provenance is supplied"})
            continue
        if item.get("contract_type") == "cost_plus":
            flags.append({"signal": "COST_PLUS_INCENTIVE",
                          "subject": str(item.get("program_id", "unknown")),
                          "meaning": "cost reimbursement may weaken cost-control incentives; inspect fee and oversight terms"})
        if item.get("revolving_door") is True:
            flags.append({"signal": "REVOLVING_DOOR_REVIEW",
                          "subject": str(item.get("person_id", "redacted_or_unknown")),
                          "meaning": "reported government-contractor role transition; verify dates, disclosure and applicable rules"})
        if item.get("lobbyist_id") or item.get("lobbying_reported") is True:
            flags.append({"signal": "LOBBYING_ALIGNMENT_REVIEW",
                          "subject": str(item.get("program_id", "unknown")),
                          "meaning": "reported lobbying relationship; reconcile client, issue, dates, disclosures and public records"})
        if item.get("agency_spend_down_incentive") is True:
            flags.append({"signal": "AGENCY_SPEND_INCENTIVE_REVIEW",
                          "subject": str(item.get("agency_id", "unknown")),
                          "meaning": "reported incentive to exhaust or grow budget; inspect budget rules and year-end obligations"})
        if item.get("political_benefit_indicator") is True:
            flags.append({"signal": "POLITICAL_BENEFIT_REVIEW",
                          "subject": str(item.get("program_id", "unknown")),
                          "meaning": "reported political-benefit indicator; independently validate evidence and causal interpretation"})
        claimed, verified = item.get("jobs_claimed"), item.get("jobs_verified")
        if isinstance(claimed, (int, float)) and verified is None:
            flags.append({"signal": "JOBS_CLAIM_UNVERIFIED",
                          "subject": str(item.get("program_id", "unknown")),
                          "meaning": "jobs figure lacks verified count, period, methodology or source"})
        elif isinstance(claimed, (int, float)) and isinstance(verified, (int, float)) and verified < claimed:
            flags.append({"signal": "JOBS_CLAIM_GAP",
                          "subject": str(item.get("program_id", "unknown")),
                          "meaning": "verified jobs count is below reported claim; reconcile definitions, dates and methodology"})
    totals: dict[str, float] = {}
    districts: dict[str, set[str]] = {}
    for item in items:
        if not _source_is_valid(item.get("source")):
            continue
        program = str(item.get("program_id", "unknown"))
        amount = item.get("benefit_amount")
        if isinstance(amount, (int, float)) and amount >= 0:
            totals[program] = totals.get(program, 0.0) + float(amount)
            if item.get("district"):
                districts.setdefault(program, set()).add(str(item["district"]))
    for program, total in totals.items():
        contractor_total = sum(float(x.get("benefit_amount", 0)) for x in items
                               if _source_is_valid(x.get("source"))
                               and str(x.get("program_id", "unknown")) == program
                               and x.get("recipient_type") == "contractor"
                               and isinstance(x.get("benefit_amount"), (int, float)))
        if total and contractor_total / total >= concentration_threshold:
            flags.append({"signal": "CONCENTRATED_CONTRACTOR_BENEFIT", "subject": program,
                          "meaning": f"contractor share >= configured threshold {concentration_threshold:.2f}; review market structure and alternatives"})
        count = len(districts.get(program, set()))
        if count >= district_spread_minimum:
            flags.append({"signal": "DISTRICT_SPREAD_PATTERN", "subject": program,
                          "meaning": f"benefit records span {count} districts; verify allocation rationale and whether geography tracks need"})
    return flags


def redirect_scenario(audited_savings: float, allocations: dict[str, float]) -> dict[str, Any]:
    """Transparent arithmetic only; not a forecast, appropriation, or promised outcome."""
    if not isinstance(audited_savings, (int, float)) or audited_savings < 0:
        raise ValueError("audited_savings_must_be_nonnegative")
    if not allocations or any(not isinstance(v, (int, float)) or v < 0 or v > 1
                              for v in allocations.values()):
        raise ValueError("allocation_shares_must_be_between_zero_and_one")
    total_share = sum(allocations.values())
    if total_share > 1 + 1e-12:
        raise ValueError("allocation_shares_exceed_one")
    amounts = {name: round(float(audited_savings) * float(share), 2)
               for name, share in allocations.items()}
    return {
        "classification": "scenario",
        "not_a_forecast_or_appropriation": True,
        "assumptions": {"audited_savings_usd": float(audited_savings),
                        "allocation_shares": dict(allocations),
                        "unallocated_share": round(1 - total_share, 10),
                        "currency": "USD", "rounding": "nearest_cent"},
        "scenario_allocations_usd": amounts,
        "total_allocated_usd": round(sum(amounts.values()), 2),
    }
