#!/usr/bin/env python3
"""Privacy-minimizing local reach ledger; stores keyed pseudonyms, never raw subject tokens."""
from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from policy_gate import authorize

EVENTS = {"reached", "engaged", "helped"}
PERIOD = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
TOKEN = re.compile(r"^[A-Za-z0-9_-]{16,128}$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")
REQUIRED_ACTION = "impact-measurement"
REQUIRED_DESTINATION = "local-impact-ledger"
REQUIRED_DATA_CLASS = "pseudonymous-impact-event"


class ImpactLedgerError(Exception):
    pass


def load_key() -> bytes:
    encoded = os.environ.get("HF_IMPACT_HMAC_KEY_B64", "")
    if not encoded:
        raise ImpactLedgerError("HF_IMPACT_HMAC_KEY_B64 is required")
    try:
        key = base64.b64decode(encoded, validate=True)
    except ValueError as exc:
        raise ImpactLedgerError("HF_IMPACT_HMAC_KEY_B64 must be valid base64") from exc
    if len(key) < 32:
        raise ImpactLedgerError("impact HMAC key must contain at least 32 random bytes")
    return key


def subject_reference(token: str, key: bytes) -> str:
    if not isinstance(token, str) or not TOKEN.fullmatch(token):
        raise ImpactLedgerError("subject token must be a random opaque 16-128 character token; do not use names, emails, or phone numbers")
    return hmac.new(key, token.encode("utf-8"), hashlib.sha256).hexdigest()


def _read_events(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    events = []
    try:
        with path.open("r", encoding="utf-8") as stream:
            for line_number, line in enumerate(stream, 1):
                if not line.strip():
                    continue
                item = json.loads(line)
                if (not isinstance(item, dict)
                        or not PERIOD.fullmatch(str(item.get("period", "")))
                        or item.get("event") not in EVENTS
                        or not isinstance(item.get("subject_ref"), str)
                        or not HEX64.fullmatch(item["subject_ref"])):
                    raise ImpactLedgerError(f"invalid ledger entry at line {line_number}")
                events.append(item)
    except (OSError, json.JSONDecodeError) as exc:
        raise ImpactLedgerError("ledger is unreadable or malformed; refusing to append") from exc
    return events


def record_event(path: Path, period: str, event: str, token: str, key: bytes,
                 policy: Any, request: Any) -> dict[str, Any]:
    if not isinstance(period, str) or not PERIOD.fullmatch(period):
        raise ImpactLedgerError("period must use YYYY-MM format")
    if event not in EVENTS:
        raise ImpactLedgerError("event must be reached, engaged, or helped")
    if (not isinstance(request, dict) or request.get("subject") != token
            or request.get("action") != REQUIRED_ACTION
            or request.get("destination") != REQUIRED_DESTINATION
            or REQUIRED_DATA_CLASS not in request.get("data_classes", [])):
        raise ImpactLedgerError("each subject requires exact, individual impact-measurement consent")
    decision = authorize(policy, request)
    if not decision.get("allowed"):
        raise ImpactLedgerError("consent denied: " + str(decision.get("reason", "unknown")))
    ref = subject_reference(token, key)
    path = path.expanduser().resolve()
    events = _read_events(path)
    if any(e["period"] == period and e["event"] == event and e["subject_ref"] == ref for e in events):
        return {"recorded": False, "reason": "duplicate_event", "period": period, "event": event}
    entry = {
        "schema": "heavenzfire.impact-event.v1",
        "period": period,
        "event": event,
        "subject_ref": ref,
        "recorded_at_utc": datetime.now(timezone.utc).isoformat(),
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    # Single-writer prototype. Do not run multiple writers against this JSONL file.
    with path.open("a", encoding="utf-8", newline="\n") as stream:
        stream.write(json.dumps(entry, sort_keys=True) + "\n")
        stream.flush()
        os.fsync(stream.fileno())
    return {"recorded": True, "period": period, "event": event}


def summarize(path: Path, period: str | None = None) -> dict[str, Any]:
    events = _read_events(path.expanduser().resolve())
    if period is not None and not PERIOD.fullmatch(period):
        raise ImpactLedgerError("period must use YYYY-MM format")
    selected = [e for e in events if period is None or e["period"] == period]
    periods = sorted({e["period"] for e in selected})
    summary: dict[str, Any] = {"periods": {}}
    for month in periods:
        month_events = [e for e in selected if e["period"] == month]
        counts = {}
        for event in sorted(EVENTS):
            refs = {e["subject_ref"] for e in month_events if e["event"] == event}
            counts[event] = len(refs)
        summary["periods"][month] = counts
    summary["classification"] = "recorded unique pseudonymous subjects; not independently verified beneficiaries"
    return summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ledger", required=True, type=Path)
    sub = parser.add_subparsers(dest="command", required=True)
    record = sub.add_parser("record")
    record.add_argument("--period", required=True)
    record.add_argument("--event", required=True, choices=sorted(EVENTS))
    record.add_argument("--subject-token", required=True)
    record.add_argument("--policy", required=True, type=Path)
    record.add_argument("--request", required=True, type=Path)
    report = sub.add_parser("report")
    report.add_argument("--period")
    args = parser.parse_args(argv)
    try:
        if args.command == "record":
            policy = json.loads(args.policy.read_text(encoding="utf-8"))
            request = json.loads(args.request.read_text(encoding="utf-8"))
            result = record_event(args.ledger, args.period, args.event,
                                  args.subject_token, load_key(), policy, request)
        else:
            result = summarize(args.ledger, args.period)
        print(json.dumps(result, indent=2, sort_keys=True))
        return 0
    except (ImpactLedgerError, OSError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
