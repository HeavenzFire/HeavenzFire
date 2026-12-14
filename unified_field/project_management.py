"""Offline-first, local-only project management primitives.

The module performs no network access. Synchronization is an explicit event-bundle
exchange; callers are responsible for transporting bundles over an authenticated,
approved channel.
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
import uuid
from datetime import date
from pathlib import Path
from typing import Any

STATUSES = ("backlog", "todo", "in_progress", "blocked", "done", "cancelled")
WORKER_LEVELS = ("quantum", "micro", "meso", "macro")


def _id(value: str | None = None) -> str:
    return value or str(uuid.uuid4())


def _day(value: str | None) -> str | None:
    if value is None:
        return None
    date.fromisoformat(value)
    return value


class ProjectManager:
    """SQLite project/task store with append-only audit events and offline bundles."""

    def __init__(self, path: str | Path):
        self.db = sqlite3.connect(str(path), isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS projects(
          project_id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS workers(
          worker_id TEXT PRIMARY KEY, name TEXT NOT NULL, level TEXT NOT NULL
            CHECK(level IN ('quantum','micro','meso','macro')),
          parent_id TEXT REFERENCES workers(worker_id), created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS tasks(
          task_id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(project_id),
          title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL CHECK(status IN ('backlog','todo','in_progress','blocked','done','cancelled')),
          priority INTEGER NOT NULL DEFAULT 3 CHECK(priority BETWEEN 1 AND 5),
          start_date TEXT, due_date TEXT, estimate_hours REAL,
          assignee_id TEXT REFERENCES workers(worker_id), created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS dependencies(
          task_id TEXT NOT NULL REFERENCES tasks(task_id),
          depends_on TEXT NOT NULL REFERENCES tasks(task_id),
          PRIMARY KEY(task_id,depends_on), CHECK(task_id <> depends_on)
        );
        CREATE TABLE IF NOT EXISTS events(
          event_id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL,
          event_type TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sync_receipts(
          event_id TEXT PRIMARY KEY, payload_hash TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS tasks_project_status ON tasks(project_id,status);
        CREATE INDEX IF NOT EXISTS events_created ON events(created_at,event_id);
        """)

    def close(self):
        self.db.close()

    def _event(self, entity_type: str, entity_id: str, event_type: str,
               payload: dict[str, Any], event_id: str | None = None,
               created_at: str = "local"):
        eid = _id(event_id)
        raw = json.dumps(payload, sort_keys=True, separators=(",", ":"), allow_nan=False)
        self.db.execute("INSERT INTO events VALUES(?,?,?,?,?,?)",
                        (eid, entity_type, entity_id, event_type, raw, created_at))
        return eid

    def create_project(self, name: str, description: str = "", project_id: str | None = None):
        if not name.strip():
            raise ValueError("project name is required")
        pid = _id(project_id)
        with self.db:
            self.db.execute("INSERT INTO projects VALUES(?,?,?,'active','local')",
                            (pid, name.strip(), description))
            self._event("project", pid, "created", {"name": name.strip(), "description": description})
        return pid

    def add_worker(self, name: str, level: str, parent_id: str | None = None,
                   worker_id: str | None = None):
        if not name.strip() or level not in WORKER_LEVELS:
            raise ValueError("worker name and valid hierarchy level are required")
        wid = _id(worker_id)
        with self.db:
            if parent_id:
                parent = self.db.execute("SELECT level FROM workers WHERE worker_id=?", (parent_id,)).fetchone()
                if not parent:
                    raise ValueError("parent worker does not exist")
                if WORKER_LEVELS.index(parent["level"]) < WORKER_LEVELS.index(level):
                    raise ValueError("worker parent must be at a higher hierarchy level")
            self.db.execute("INSERT INTO workers VALUES(?,?,?,?,?)",
                            (wid, name.strip(), level, parent_id, "local"))
            self._event("worker", wid, "created",
                        {"name": name.strip(), "level": level, "parent_id": parent_id})
        return wid

    def create_task(self, project_id: str, title: str, *, description: str = "",
                    status: str = "backlog", priority: int = 3,
                    start_date: str | None = None, due_date: str | None = None,
                    estimate_hours: float | None = None, assignee_id: str | None = None,
                    task_id: str | None = None):
        if not title.strip() or status not in STATUSES:
            raise ValueError("task title and valid status are required")
        if isinstance(priority, bool) or not isinstance(priority, int) or not 1 <= priority <= 5:
            raise ValueError("priority must be an integer from 1 to 5")
        start, due = _day(start_date), _day(due_date)
        if start and due and due < start:
            raise ValueError("due_date cannot precede start_date")
        if estimate_hours is not None:
            if isinstance(estimate_hours, bool) or not isinstance(estimate_hours, (int, float)):
                raise ValueError("estimate_hours must be a finite non-negative number")
            if not __import__("math").isfinite(estimate_hours) or estimate_hours < 0:
                raise ValueError("estimate_hours must be a finite non-negative number")
        tid = _id(task_id)
        payload = {"project_id": project_id, "title": title.strip(), "description": description,
                   "status": status, "priority": priority, "start_date": start, "due_date": due,
                   "estimate_hours": estimate_hours, "assignee_id": assignee_id}
        with self.db:
            self.db.execute("""INSERT INTO tasks(task_id,project_id,title,description,status,priority,
                start_date,due_date,estimate_hours,assignee_id,created_at,updated_at)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?)""",
                (tid, project_id, title.strip(), description, status, priority, start, due,
                 estimate_hours, assignee_id, "local", "local"))
            self._event("task", tid, "created", payload)
        return tid

    def add_dependency(self, task_id: str, depends_on: str):
        if task_id == depends_on:
            raise ValueError("task cannot depend on itself")
        with self.db:
            for tid in (task_id, depends_on):
                if not self.db.execute("SELECT 1 FROM tasks WHERE task_id=?", (tid,)).fetchone():
                    raise ValueError("both dependency tasks must exist")
            graph = {}
            for row in self.db.execute("SELECT task_id,depends_on FROM dependencies"):
                graph.setdefault(row["task_id"], set()).add(row["depends_on"])
            stack, seen = [depends_on], set()
            while stack:
                node = stack.pop()
                if node == task_id:
                    raise ValueError("dependency would create a cycle")
                if node not in seen:
                    seen.add(node)
                    stack.extend(graph.get(node, ()))
            self.db.execute("INSERT INTO dependencies VALUES(?,?)", (task_id, depends_on))
            self._event("dependency", f"{task_id}:{depends_on}", "added",
                        {"task_id": task_id, "depends_on": depends_on})

    def set_status(self, task_id: str, status: str):
        if status not in STATUSES:
            raise ValueError("invalid task status")
        with self.db:
            row = self.db.execute("SELECT status FROM tasks WHERE task_id=?", (task_id,)).fetchone()
            if not row:
                raise ValueError("task does not exist")
            if status == "done":
                blockers = self.db.execute("""SELECT t.task_id FROM dependencies d
                    JOIN tasks t ON t.task_id=d.depends_on
                    WHERE d.task_id=? AND t.status<>'done'""", (task_id,)).fetchall()
                if blockers:
                    raise ValueError("cannot complete task while prerequisites are unfinished")
            old = row["status"]
            self.db.execute("UPDATE tasks SET status=?,updated_at='local' WHERE task_id=?",
                            (status, task_id))
            self._event("task", task_id, "status_changed", {"from": old, "to": status})

    def kanban(self, project_id: str):
        rows = self.db.execute("""SELECT task_id,title,status,priority,due_date,assignee_id
            FROM tasks WHERE project_id=? ORDER BY priority, due_date, title""", (project_id,))
        board = {s: [] for s in STATUSES}
        for row in rows:
            board[row["status"]].append(dict(row))
        return board

    def gantt(self, project_id: str):
        rows = self.db.execute("""SELECT task_id,title,start_date,due_date,estimate_hours,status
            FROM tasks WHERE project_id=? ORDER BY start_date,due_date,title""", (project_id,))
        return [dict(r) for r in rows]

    def hierarchy(self):
        return [dict(r) for r in self.db.execute("""WITH RECURSIVE tree(worker_id,name,level,parent_id,depth,path)
            AS (SELECT worker_id,name,level,parent_id,0,name FROM workers WHERE parent_id IS NULL
                UNION ALL SELECT w.worker_id,w.name,w.level,w.parent_id,t.depth+1,t.path||' / '||w.name
                FROM workers w JOIN tree t ON w.parent_id=t.worker_id)
            SELECT worker_id,name,level,parent_id,depth,path FROM tree ORDER BY path""")]

    def export_events(self, after_event_id: str | None = None):
        if after_event_id:
            found = self.db.execute("SELECT created_at,event_id FROM events WHERE event_id=?",
                                    (after_event_id,)).fetchone()
            if not found:
                raise ValueError("unknown event cursor")
            rows = self.db.execute("""SELECT * FROM events WHERE created_at>? OR
                (created_at=? AND event_id>?) ORDER BY created_at,event_id""",
                (found["created_at"], found["created_at"], after_event_id))
        else:
            rows = self.db.execute("SELECT * FROM events ORDER BY created_at,event_id")
        return {"schema": 1, "events": [dict(r) for r in rows]}

    def import_events(self, bundle: dict[str, Any]):
        """Import ledger records idempotently; never replay remote commands automatically."""
        if not isinstance(bundle, dict) or bundle.get("schema") != 1 or not isinstance(bundle.get("events"), list):
            raise ValueError("unsupported sync bundle")
        imported = 0
        with self.db:
            for event in bundle["events"]:
                required = {"event_id","entity_type","entity_id","event_type","payload_json","created_at"}
                if not isinstance(event, dict) or not required.issubset(event):
                    raise ValueError("malformed event")
                raw = event["payload_json"]
                payload = json.loads(raw)
                canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), allow_nan=False)
                if canonical != raw:
                    raise ValueError("non-canonical event payload")
                fingerprint = json.dumps(event, sort_keys=True, separators=(",", ":"))
                digest = hashlib.sha256(fingerprint.encode()).hexdigest()
                existing = self.db.execute("SELECT payload_hash FROM sync_receipts WHERE event_id=?",
                                           (event["event_id"],)).fetchone()
                if existing:
                    if existing["payload_hash"] != digest:
                        raise ValueError("sync conflict: event ID reused with different content")
                    continue
                self.db.execute("INSERT INTO events VALUES(?,?,?,?,?,?)",
                    tuple(event[k] for k in ("event_id","entity_type","entity_id","event_type","payload_json","created_at")))
                self.db.execute("INSERT INTO sync_receipts VALUES(?,?)", (event["event_id"], digest))
                imported += 1
        return {"imported": imported, "duplicates": len(bundle["events"]) - imported}

    def event_count(self):
        return self.db.execute("SELECT COUNT(*) FROM events").fetchone()[0]
