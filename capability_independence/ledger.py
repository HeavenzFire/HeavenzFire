"""Append-only hash-chained JSONL evidence ledger (stdlib only)."""
from __future__ import annotations

import json
from hashlib import sha256
from pathlib import Path
from typing import Any


GENESIS = "0" * 64


class EvidenceLedger:
    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)

    def append(self, event: dict[str, Any]) -> dict[str, Any]:
        # Normalize through JSON before hashing so the returned, persisted, and
        # reloaded event have exactly the same representation (including keys).
        normalized_event = json.loads(json.dumps(event, ensure_ascii=False, allow_nan=False))
        previous = self.last_hash()
        body = {"sequence": self.count(), "previous_hash": previous, "event": normalized_event}
        canonical = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        record = {**body, "record_hash": sha256(canonical.encode("utf-8")).hexdigest()}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("a", encoding="utf-8", newline="\n") as stream:
            stream.write(json.dumps(record, sort_keys=True, ensure_ascii=False) + "\n")
            stream.flush()
        return record

    def records(self) -> list[dict[str, Any]]:
        if not self.path.exists():
            return []
        with self.path.open(encoding="utf-8") as stream:
            return [json.loads(line) for line in stream if line.strip()]

    def count(self) -> int:
        return len(self.records())

    def last_hash(self) -> str:
        records = self.records()
        return records[-1]["record_hash"] if records else GENESIS

    def verify(self) -> bool:
        previous = GENESIS
        for index, record in enumerate(self.records()):
            body = {"sequence": record["sequence"], "previous_hash": record["previous_hash"],
                    "event": record["event"]}
            canonical = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
            expected = sha256(canonical.encode("utf-8")).hexdigest()
            if record["sequence"] != index or record["previous_hash"] != previous:
                return False
            if record["record_hash"] != expected:
                return False
            previous = expected
        return True
