"""Batch sunset review for program and authorization records."""
from __future__ import annotations

from typing import Any, Iterable

from .core import Gate, GateResult, sunset_gate


def sunset_scan(records: Iterable[dict[str, Any]], *, as_of: str | None = None,
                warning_days: int = 180) -> list[dict[str, Any]]:
    """Evaluate all records; missing expiry is HOLD, never an invented date."""
    results = []
    for record in records:
        expiry = record.get("expires_on")
        if not expiry:
            result = GateResult(Gate.HOLD, "SUNSET_EXPIRY_MISSING",
                                ("expires_on_required",))
        else:
            result = sunset_gate(expiry, as_of=as_of,
                                 renewal_evidence=record.get("renewal_evidence", ()),
                                 warning_days=warning_days)
        results.append({
            "program_id": record.get("program_id"),
            "record_type": record.get("record_type", "program_or_authorization"),
            "result": result.as_dict(),
        })
    return results
