"""Minimal heavenzfire.event.v1 validation and append-only JSONL writer."""
import json
from datetime import datetime, timezone
from pathlib import Path

REQUIRED = {"schema","event_id","event_type","timestamp_utc","experiment_id",
            "producer","evidence","adjudication"}

def validate_event(event):
    missing = REQUIRED - set(event)
    if missing:
        raise ValueError(f"missing fields: {sorted(missing)}")
    if event["schema"] != "heavenzfire.event.v1":
        raise ValueError("unsupported schema")
    if not isinstance(event["event_id"], str) or not event["event_id"]:
        raise ValueError("event_id must be non-empty")
    ts = event["timestamp_utc"]
    if not isinstance(ts, str) or not ts.endswith("Z"):
        raise ValueError("timestamp must be UTC ISO-8601 ending Z")
    parsed = datetime.fromisoformat(ts[:-1] + "+00:00")
    if parsed.tzinfo is None or parsed.utcoffset() != timezone.utc.utcoffset(parsed):
        raise ValueError("timestamp must be UTC")
    for key in ("producer","evidence","adjudication"):
        if not isinstance(event[key], dict):
            raise ValueError(f"{key} must be an object")
    return True

def append_event(path, event):
    validate_event(event)
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(event, sort_keys=True, allow_nan=False) + "\n")
