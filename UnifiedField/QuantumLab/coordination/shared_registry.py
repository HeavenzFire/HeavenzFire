"""Cross-process, local-disk task registry for cooperating GPT/agent sessions.

All participants must use this module and the same registry directory. A local
OS file lock serializes read-modify-write operations; JSON replacement is atomic.
This is a coordination primitive, not automatic discovery of GPT sessions.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Iterator

SCHEMA = "heavenzfire.shared-task-registry.v1"


def _utc() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def _exclusive_lock(path: Path, timeout: float = 10.0) -> Iterator[None]:
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = path.open("a+b")
    try:
        if os.name == "nt":
            import msvcrt
            deadline = time.monotonic() + timeout
            while True:
                try:
                    handle.seek(0)
                    msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                    break
                except OSError:
                    if time.monotonic() >= deadline:
                        raise TimeoutError(f"registry lock timed out: {path}")
                    time.sleep(0.05)
            try:
                yield
            finally:
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            deadline = time.monotonic() + timeout
            while True:
                try:
                    fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    if time.monotonic() >= deadline:
                        raise TimeoutError(f"registry lock timed out: {path}")
                    time.sleep(0.05)
            try:
                yield
            finally:
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
    finally:
        handle.close()


class RegistryError(RuntimeError):
    pass


class TaskNotFound(RegistryError):
    pass


class TaskOwnershipError(RegistryError):
    pass


class SharedTaskRegistry:
    def __init__(self, root: str | Path, *, lock_timeout: float = 10.0):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.data_path = self.root / "tasks.json"
        self.lock_path = self.root / "tasks.lock"
        self.lock_timeout = lock_timeout

    def _read(self) -> dict:
        if not self.data_path.exists():
            return {"schema": SCHEMA, "revision": 0, "tasks": []}
        data = json.loads(self.data_path.read_text(encoding="utf-8"))
        if data.get("schema") != SCHEMA or not isinstance(data.get("tasks"), list):
            raise RegistryError("registry schema is invalid; refusing to overwrite")
        return data

    def _write(self, data: dict) -> None:
        data["revision"] = int(data.get("revision", 0)) + 1
        temporary = self.root / ("tasks." + uuid.uuid4().hex + ".tmp")
        try:
            temporary.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n", encoding="utf-8")
            os.replace(temporary, self.data_path)
        finally:
            if temporary.exists():
                temporary.unlink()

    def submit(self, title: str, *, created_by: str, payload: dict | None = None,
               idempotency_key: str | None = None) -> dict:
        title = str(title).strip()
        created_by = str(created_by).strip()
        if not title or len(title) > 240 or not created_by or len(created_by) > 120:
            raise ValueError("title and created_by are required and length-bounded")
        if payload is not None and not isinstance(payload, dict):
            raise TypeError("payload must be a JSON object")
        with _exclusive_lock(self.lock_path, self.lock_timeout):
            data = self._read()
            if idempotency_key:
                for existing in data["tasks"]:
                    if existing.get("idempotency_key") == idempotency_key:
                        return dict(existing)
            task = {
                "task_id": uuid.uuid4().hex,
                "title": title,
                "created_by": created_by,
                "created_at": _utc(),
                "status": "queued",
                "owner": None,
                "lease_expires_at": None,
                "attempts": 0,
                "idempotency_key": idempotency_key,
                "payload": payload or {},
                "result": None,
                "error": None,
                "history": [{"at": _utc(), "event": "submitted", "actor": created_by}],
            }
            data["tasks"].append(task)
            self._write(data)
            return dict(task)

    def claim_next(self, owner: str, *, lease_seconds: int = 90, task_id: str | None = None, idempotency_key: str | None = None) -> dict | None:
        owner = str(owner).strip()
        if not owner or len(owner) > 120 or not 5 <= lease_seconds <= 3600:
            raise ValueError("owner is required; lease_seconds must be 5..3600")
        with _exclusive_lock(self.lock_path, self.lock_timeout):
            data = self._read()
            # Lease time starts only after lock acquisition and state loading complete.
            now = time.time()
            changed = False
            for task in data["tasks"]:
                if task["status"] == "running" and task.get("lease_epoch", 0) <= now:
                    task.update(status="queued", owner=None, lease_expires_at=None, lease_epoch=0)
                    task["history"].append({"at": _utc(), "event": "lease_expired_requeued", "actor": "registry"})
                    changed = True
            queued = [t for t in data["tasks"] if t["status"] == "queued" and (task_id is None or t["task_id"] == task_id) and (idempotency_key is None or t.get("idempotency_key") == idempotency_key)]
            queued.sort(key=lambda t: (t["created_at"], t["task_id"]))
            if not queued:
                if changed:
                    self._write(data)
                return None
            task = queued[0]
            task.update(status="running", owner=owner, attempts=task["attempts"] + 1,
                        lease_epoch=now + lease_seconds,
                        lease_expires_at=datetime.fromtimestamp(now + lease_seconds, timezone.utc).isoformat())
            task["history"].append({"at": _utc(), "event": "claimed", "actor": owner})
            self._write(data)
            return dict(task)

    def _owned_update(self, task_id: str, owner: str, status: str, *,
                      result: dict | None = None, error: str | None = None,
                      lease_seconds: int | None = None) -> dict:
        owner = str(owner).strip()
        if not owner or len(owner) > 120:
            raise ValueError("owner must contain 1..120 non-whitespace characters")
        with _exclusive_lock(self.lock_path, self.lock_timeout):
            data = self._read()
            task = next((t for t in data["tasks"] if t["task_id"] == task_id), None)
            if task is None:
                raise TaskNotFound(task_id)
            if task["status"] != "running" or task.get("owner") != owner:
                raise TaskOwnershipError("task is not running under this owner")
            if task.get("lease_epoch", 0) <= time.time():
                raise TaskOwnershipError("task lease expired; reclaim it before updating")
            now = time.time()
            if status == "running":
                if lease_seconds is None or not 5 <= lease_seconds <= 3600:
                    raise ValueError("heartbeat lease_seconds must be 5..3600")
                task.update(lease_epoch=now + lease_seconds,
                            lease_expires_at=datetime.fromtimestamp(now + lease_seconds, timezone.utc).isoformat())
                event = "heartbeat"
            else:
                task.update(status=status, result=result, error=error, owner=None,
                            lease_epoch=0, lease_expires_at=None, completed_at=_utc())
                event = status
            task["history"].append({"at": _utc(), "event": event, "actor": owner})
            self._write(data)
            return dict(task)

    def heartbeat(self, task_id: str, owner: str, *, lease_seconds: int = 90) -> dict:
        return self._owned_update(task_id, owner, "running", lease_seconds=lease_seconds)

    def complete(self, task_id: str, owner: str, result: dict | None = None) -> dict:
        if result is not None and not isinstance(result, dict):
            raise TypeError("result must be a JSON object")
        return self._owned_update(task_id, owner, "completed", result=result or {})

    def fail(self, task_id: str, owner: str, error: str) -> dict:
        return self._owned_update(task_id, owner, "failed", error=str(error)[:2000])

    def list_tasks(self, *, status: str | None = None) -> list[dict]:
        with _exclusive_lock(self.lock_path, self.lock_timeout):
            tasks = self._read()["tasks"]
            return [dict(t) for t in tasks if status is None or t["status"] == status]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="HeavenzFire shared local task registry")
    parser.add_argument("--root", default=str(Path(__file__).resolve().parent / "state"))
    sub = parser.add_subparsers(dest="command", required=True)
    add = sub.add_parser("submit")
    add.add_argument("--title", required=True)
    add.add_argument("--owner", required=True)
    add.add_argument("--key")
    add.add_argument("--payload", default="{}")
    claim = sub.add_parser("claim")
    claim.add_argument("--owner", required=True)
    claim.add_argument("--lease", type=int, default=90)
    claim.add_argument("--task-id")
    claim.add_argument("--idempotency-key")
    for name in ("heartbeat", "complete", "fail"):
        action = sub.add_parser(name)
        action.add_argument("task_id")
        action.add_argument("--owner", required=True)
        if name == "heartbeat":
            action.add_argument("--lease", type=int, default=90)
        elif name == "complete":
            action.add_argument("--result", default="{}")
        else:
            action.add_argument("--error", required=True)
    listing = sub.add_parser("list")
    listing.add_argument("--status", choices=("queued", "running", "completed", "failed"))
    args = parser.parse_args(argv)
    registry = SharedTaskRegistry(args.root)
    try:
        if args.command == "submit":
            output = registry.submit(args.title, created_by=args.owner,
                                     idempotency_key=args.key, payload=json.loads(args.payload))
        elif args.command == "claim":
            output = registry.claim_next(args.owner, lease_seconds=args.lease, task_id=args.task_id, idempotency_key=args.idempotency_key)
        elif args.command == "heartbeat":
            output = registry.heartbeat(args.task_id, args.owner, lease_seconds=args.lease)
        elif args.command == "complete":
            output = registry.complete(args.task_id, args.owner, json.loads(args.result))
        elif args.command == "fail":
            output = registry.fail(args.task_id, args.owner, args.error)
        else:
            output = registry.list_tasks(status=args.status)
        print(json.dumps(output, indent=2, sort_keys=True))
        return 0
    except (RegistryError, ValueError, TypeError, json.JSONDecodeError) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
