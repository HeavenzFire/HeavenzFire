"""Append-only JSONL provenance ledger with a SHA-256 hash chain."""
from __future__ import annotations
import hashlib, json
from pathlib import Path

GENESIS = "0" * 64

class ProvenanceLedger:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.touch(exist_ok=True)

    def _records(self):
        for line in self.path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                yield json.loads(line)

    def append(self, event: dict) -> dict:
        records = list(self._records())
        previous = records[-1]["record_hash"] if records else GENESIS
        body = {"sequence": len(records) + 1, "previous_hash": previous, "event": event}
        encoded = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()
        record = {**body, "record_hash": hashlib.sha256(encoded).hexdigest()}
        with self.path.open("a", encoding="utf-8", newline="\n") as handle:
            handle.write(json.dumps(record, sort_keys=True, separators=(",", ":"), ensure_ascii=False) + "\n")
        return record

    def verify(self) -> bool:
        previous = GENESIS
        for index, record in enumerate(self._records(), start=1):
            body = {k: record[k] for k in ("sequence", "previous_hash", "event")}
            encoded = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()
            if record.get("sequence") != index or record.get("previous_hash") != previous:
                return False
            expected = hashlib.sha256(encoded).hexdigest()
            if record.get("record_hash") != expected:
                return False
            previous = expected
        return True
