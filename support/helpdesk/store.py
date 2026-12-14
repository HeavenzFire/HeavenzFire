"""Small JSONL ticket store; no network access or telemetry."""
from __future__ import annotations
import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

STATUSES = {"open", "in_progress", "waiting", "resolved", "closed"}
PRIORITIES = {"low", "normal", "high", "urgent"}

def _now() -> str:
    return datetime.now(timezone.utc).isoformat()

def _clean_text(value: str, limit: int = 4000) -> str:
    if not isinstance(value, str):
        raise ValueError("text fields must be strings")
    value = value.strip()
    if not value or len(value) > limit:
        raise ValueError(f"text must contain 1..{limit} characters")
    if any(ord(c) < 32 and c not in "\n\t" for c in value):
        raise ValueError("control characters are not allowed")
    return value

class TicketStore:
    """Append-only event history persisted locally as UTF-8 JSONL."""
    def __init__(self, path: str | Path):
        self.path = Path(path).expanduser()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if self.path.exists() and self.path.is_symlink():
            raise ValueError("ticket store must not be a symlink")

    def _read(self) -> list[dict[str, Any]]:
        if not self.path.exists():
            return []
        if self.path.stat().st_size > 10 * 1024 * 1024:
            raise ValueError("ticket store exceeds 10 MiB safety limit")
        rows = []
        with self.path.open("r", encoding="utf-8") as stream:
            for number, line in enumerate(stream, 1):
                try:
                    row = json.loads(line)
                except json.JSONDecodeError as exc:
                    raise ValueError(f"invalid JSONL at line {number}") from exc
                if not isinstance(row, dict):
                    raise ValueError(f"invalid record at line {number}")
                rows.append(row)
        return rows

    def events(self) -> list[dict[str, Any]]:
        return self._read()

    def tickets(self) -> dict[str, dict[str, Any]]:
        result: dict[str, dict[str, Any]] = {}
        for event in self._read():
            tid = event.get("ticket_id")
            if not isinstance(tid, str):
                continue
            ticket = result.setdefault(tid, {"ticket_id": tid, "history": []})
            ticket["history"].append(event)
            for key in ("title", "description", "status", "priority", "assignee", "created_at", "updated_at"):
                if key in event:
                    ticket[key] = event[key]
        return result

    def _append(self, event: dict[str, Any]) -> None:
        payload = (json.dumps(event, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")
        fd = os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(fd, "ab") as stream:
            stream.write(payload)
            stream.flush()
            os.fsync(stream.fileno())

    def create(self, title: str, description: str, priority: str = "normal", assignee: str = "") -> dict[str, Any]:
        title = _clean_text(title, 200)
        description = _clean_text(description)
        if priority not in PRIORITIES:
            raise ValueError("invalid priority")
        if assignee:
            assignee = _clean_text(assignee, 120)
        tickets = self.tickets()
        ticket_id = f"HF-{len(tickets) + 1:06d}"
        now = _now()
        event = {"ticket_id": ticket_id, "action": "created", "title": title,
                 "description": description, "status": "open", "priority": priority,
                 "assignee": assignee, "created_at": now, "updated_at": now}
        self._append(event)
        return event

    def update(self, ticket_id: str, *, status: str | None = None,
               priority: str | None = None, assignee: str | None = None,
               note: str | None = None) -> dict[str, Any]:
        if ticket_id not in self.tickets():
            raise KeyError(ticket_id)
        event: dict[str, Any] = {"ticket_id": ticket_id, "action": "updated", "updated_at": _now()}
        if status is not None:
            if status not in STATUSES:
                raise ValueError("invalid status")
            event["status"] = status
        if priority is not None:
            if priority not in PRIORITIES:
                raise ValueError("invalid priority")
            event["priority"] = priority
        if assignee is not None:
            event["assignee"] = _clean_text(assignee, 120) if assignee else ""
        if note is not None:
            event["note"] = _clean_text(note, 1000)
        if len(event) == 3:
            raise ValueError("at least one update field is required")
        self._append(event)
        return event

    def export(self, destination: str | Path) -> Path:
        target = Path(destination).expanduser()
        target.parent.mkdir(parents=True, exist_ok=True)
        data = json.dumps({"schema": "heavenzfire.helpdesk.v1", "events": self._read()},
                          indent=2, sort_keys=True, ensure_ascii=False) + "\n"
        fd, temp_name = tempfile.mkstemp(prefix=".helpdesk-", dir=str(target.parent))
        try:
            os.fchmod(fd, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as stream:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temp_name, target)
        except Exception:
            try:
                os.unlink(temp_name)
            except OSError:
                pass
            raise
        return target
