"""SQLite event store with an explicit location-free schema."""
from __future__ import annotations
import json
import sqlite3
import time
from pathlib import Path
from typing import Any

_ALLOWED_FIELDS = {"engine_load_pct", "coolant_temp_c", "engine_rpm", "vehicle_speed_kph", "dtc_codes", "adapter_status"}

class LocalEventStore:
    def __init__(self, path: str | Path = ":memory:"):
        self.path = str(path)
        self.db = sqlite3.connect(self.path)
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("""CREATE TABLE IF NOT EXISTS vehicle_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created_at REAL NOT NULL,
            event_type TEXT NOT NULL,
            payload_json TEXT NOT NULL
        )""")
        self.db.commit()

    def append(self, event_type: str, payload: dict[str, Any], created_at: float | None = None) -> int:
        if not isinstance(event_type, str) or not event_type or len(event_type) > 64:
            raise ValueError("invalid event type")
        if not isinstance(payload, dict) or set(payload) - _ALLOWED_FIELDS:
            raise ValueError("payload contains unsupported fields (location and identifiers are prohibited)")
        encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), allow_nan=False)
        cur = self.db.execute("INSERT INTO vehicle_events(created_at,event_type,payload_json) VALUES(?,?,?)",
                              (time.time() if created_at is None else float(created_at), event_type, encoded))
        self.db.commit()
        return int(cur.lastrowid)

    def events(self) -> list[dict[str, Any]]:
        rows = self.db.execute("SELECT id,created_at,event_type,payload_json FROM vehicle_events ORDER BY id").fetchall()
        return [{"id": r[0], "created_at": r[1], "event_type": r[2], "payload": json.loads(r[3])} for r in rows]

    def close(self) -> None:
        self.db.close()
