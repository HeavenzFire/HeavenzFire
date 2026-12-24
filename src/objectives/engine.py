"""Evidence-gated objective tracking with durable SQLite state.

Completion is a derived state, never a user-editable flag. Submitted evidence
must be independently verified by an actor other than its submitter. The
engine records a hash-chained audit event for every accepted mutation.
This module coordinates one SQLite database; it is not a distributed consensus
service and does not itself authenticate actors or inspect external artifacts.
"""
from __future__ import annotations
import hashlib, json, re, sqlite3, time, uuid
from pathlib import Path
from typing import Any, Callable

_HASH = re.compile(r"^[a-f0-9]{64}$")

class ObjectiveError(ValueError):
    """Invalid objective operation or state."""

class DependencyError(ObjectiveError):
    """A dependency is missing, cyclic, or incomplete."""

class EvidenceError(ObjectiveError):
    """Evidence failed integrity or independent-verification requirements."""

def _text(value: Any, field: str, limit: int = 500) -> str:
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > limit:
        raise ObjectiveError(f"{field}_invalid")
    return value.strip()

def _json(value: Any) -> str:
    try:
        return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)
    except (TypeError, ValueError) as exc:
        raise ObjectiveError("value_must_be_finite_json") from exc

class ObjectiveEngine:
    """Room-scoped DAG objectives with append-only evidence and audit history."""

    def __init__(self, database: str | Path, *, clock: Callable[[], float] = time.time):
        self.path, self._clock = str(database), clock
        self.db = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("PRAGMA busy_timeout=10000")
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS objectives (
          objective_id TEXT NOT NULL, room_id TEXT NOT NULL, title TEXT NOT NULL,
          description TEXT NOT NULL, created_by TEXT NOT NULL, created_at REAL NOT NULL,
          PRIMARY KEY(room_id, objective_id));
        CREATE INDEX IF NOT EXISTS objectives_room ON objectives(room_id);
        CREATE TABLE IF NOT EXISTS dependencies (
          room_id TEXT NOT NULL, objective_id TEXT NOT NULL, depends_on TEXT NOT NULL,
          PRIMARY KEY(room_id, objective_id, depends_on),
          FOREIGN KEY(room_id, objective_id) REFERENCES objectives(room_id, objective_id),
          FOREIGN KEY(room_id, depends_on) REFERENCES objectives(room_id, objective_id),
          CHECK(objective_id <> depends_on));
        CREATE TABLE IF NOT EXISTS progress_events (
          event_id TEXT PRIMARY KEY, room_id TEXT NOT NULL, objective_id TEXT NOT NULL,
          actor TEXT NOT NULL, action TEXT NOT NULL, detail_json TEXT NOT NULL,
          created_at REAL NOT NULL,
          FOREIGN KEY(room_id, objective_id) REFERENCES objectives(room_id, objective_id));
        CREATE INDEX IF NOT EXISTS progress_objective ON progress_events(room_id, objective_id, created_at);
        CREATE TABLE IF NOT EXISTS evidence (
          evidence_id TEXT PRIMARY KEY, room_id TEXT NOT NULL, objective_id TEXT NOT NULL,
          submitted_by TEXT NOT NULL, kind TEXT NOT NULL, artifact_sha256 TEXT NOT NULL,
          artifact_uri TEXT, summary TEXT NOT NULL, submitted_at REAL NOT NULL,
          verified_by TEXT, verdict TEXT, verification_note TEXT, verified_at REAL,
          FOREIGN KEY(room_id, objective_id) REFERENCES objectives(room_id, objective_id),
          CHECK(verdict IS NULL OR verdict IN ('accepted','rejected')));
        CREATE INDEX IF NOT EXISTS evidence_objective ON evidence(room_id, objective_id);
        CREATE TABLE IF NOT EXISTS audit (
          sequence INTEGER PRIMARY KEY AUTOINCREMENT, event_json TEXT NOT NULL,
          previous_hash TEXT NOT NULL, entry_hash TEXT NOT NULL UNIQUE);
        """)

    def close(self) -> None:
        self.db.close()
    def __enter__(self) -> "ObjectiveEngine":
        return self
    def __exit__(self, *_: object) -> None:
        self.close()

    def _audit(self, event: dict[str, Any]) -> None:
        row = self.db.execute("SELECT entry_hash FROM audit ORDER BY sequence DESC LIMIT 1").fetchone()
        previous = row[0] if row else "0" * 64
        payload = _json({"event": event, "previous_hash": previous})
        digest = hashlib.sha256(payload.encode()).hexdigest()
        self.db.execute("INSERT INTO audit(event_json,previous_hash,entry_hash) VALUES(?,?,?)",
                        (_json(event), previous, digest))

    def create(self, room_id: str, objective_id: str, title: str, description: str,
               created_by: str, *, depends_on: list[str] | tuple[str, ...] = ()) -> dict[str, Any]:
        room, oid = _text(room_id, "room_id", 128), _text(objective_id, "objective_id", 128)
        title, description = _text(title, "title", 240), _text(description, "description", 8000)
        actor = _text(created_by, "created_by", 128)
        deps = tuple(dict.fromkeys(_text(x, "dependency_id", 128) for x in depends_on))
        if oid in deps:
            raise DependencyError("objective_cannot_depend_on_itself")
        now = float(self._clock())
        self.db.execute("BEGIN IMMEDIATE")
        try:
            self.db.execute("INSERT INTO objectives(objective_id,room_id,title,description,created_by,created_at) VALUES(?,?,?,?,?,?)",
                            (oid, room, title, description, actor, now))
            for dep in deps:
                if not self.db.execute("SELECT 1 FROM objectives WHERE room_id=? AND objective_id=?", (room, dep)).fetchone():
                    raise DependencyError("dependency_not_found_in_room:" + dep)
                self.db.execute("INSERT INTO dependencies(room_id,objective_id,depends_on) VALUES(?,?,?)", (room, oid, dep))
            if self._has_cycle(room):
                raise DependencyError("dependency_cycle_detected")
            self._event(room, oid, actor, "objective_created", {"dependencies": list(deps)})
            self._audit({"room_id": room, "objective_id": oid, "actor": actor, "action": "objective_created", "dependencies": list(deps), "at": now})
            self.db.execute("COMMIT")
        except Exception:
            self.db.execute("ROLLBACK")
            raise
        return self.get(room, oid)

    def _has_cycle(self, room: str) -> bool:
        graph: dict[str, list[str]] = {}
        for row in self.db.execute("SELECT objective_id,depends_on FROM dependencies WHERE room_id=?", (room,)):
            graph.setdefault(row[0], []).append(row[1])
        visiting: set[str] = set()
        visited: set[str] = set()
        def visit(node: str) -> bool:
            if node in visiting: return True
            if node in visited: return False
            visiting.add(node)
            if any(visit(child) for child in graph.get(node, ())): return True
            visiting.remove(node)
            visited.add(node)
            return False
        return any(visit(node) for node in graph)

    def _event(self, room: str, oid: str, actor: str, action: str, detail: dict[str, Any]) -> None:
        self.db.execute("INSERT INTO progress_events VALUES(?,?,?,?,?,?,?)",
                        (str(uuid.uuid4()), room, oid, actor, action, _json(detail), float(self._clock())))

    def submit_evidence(self, room_id: str, objective_id: str, submitted_by: str,
                        kind: str, artifact_sha256: str, summary: str, *,
                        artifact_uri: str | None = None) -> str:
        room, oid = _text(room_id, "room_id", 128), _text(objective_id, "objective_id", 128)
        actor, kind = _text(submitted_by, "submitted_by", 128), _text(kind, "kind", 80)
        summary = _text(summary, "summary", 2000)
        if not isinstance(artifact_sha256, str) or not _HASH.fullmatch(artifact_sha256):
            raise EvidenceError("artifact_sha256_must_be_lowercase_sha256")
        if artifact_uri is not None:
            artifact_uri = _text(artifact_uri, "artifact_uri", 2000)
            if not artifact_uri.startswith(("https://", "file://", "artifact://")):
                raise EvidenceError("artifact_uri_scheme_not_allowed")
        self._require_objective(room, oid)
        eid, now = str(uuid.uuid4()), float(self._clock())
        self.db.execute("BEGIN IMMEDIATE")
        try:
            self.db.execute("INSERT INTO evidence(evidence_id,room_id,objective_id,submitted_by,kind,artifact_sha256,artifact_uri,summary,submitted_at) VALUES(?,?,?,?,?,?,?,?,?)",
                            (eid, room, oid, actor, kind, artifact_sha256, artifact_uri, summary, now))
            self._event(room, oid, actor, "evidence_submitted", {"evidence_id": eid, "sha256": artifact_sha256, "kind": kind})
            self._audit({"room_id": room, "objective_id": oid, "actor": actor, "action": "evidence_submitted", "evidence_id": eid, "sha256": artifact_sha256, "at": now})
            self.db.execute("COMMIT")
        except Exception:
            self.db.execute("ROLLBACK")
            raise
        return eid

    def verify_evidence(self, evidence_id: str, verified_by: str, verdict: str,
                        verification_note: str, *, observed_sha256: str) -> None:
        eid, verifier = _text(evidence_id, "evidence_id", 128), _text(verified_by, "verified_by", 128)
        note = _text(verification_note, "verification_note", 2000)
        if verdict not in {"accepted", "rejected"}:
            raise EvidenceError("verdict_must_be_accepted_or_rejected")
        if not isinstance(observed_sha256, str) or not _HASH.fullmatch(observed_sha256):
            raise EvidenceError("observed_sha256_must_be_lowercase_sha256")
        self.db.execute("BEGIN IMMEDIATE")
        try:
            row = self.db.execute("SELECT evidence.*, objectives.created_by AS objective_creator FROM evidence JOIN objectives USING(room_id, objective_id) WHERE evidence_id=?", (eid,)).fetchone()
            if not row: raise EvidenceError("evidence_not_found")
            if verifier in {row["submitted_by"], row["objective_creator"]}: raise EvidenceError("independent_verifier_required")
            if row["verdict"] is not None: raise EvidenceError("evidence_verification_is_immutable")
            if observed_sha256 != row["artifact_sha256"]: verdict = "rejected"
            now = float(self._clock())
            self.db.execute("UPDATE evidence SET verified_by=?,verdict=?,verification_note=?,verified_at=? WHERE evidence_id=? AND verdict IS NULL",
                            (verifier, verdict, note, now, eid))
            self._event(row["room_id"], row["objective_id"], verifier, "evidence_verified",
                        {"evidence_id": eid, "verdict": verdict, "observed_sha256": observed_sha256})
            self._audit({"room_id": row["room_id"], "objective_id": row["objective_id"], "actor": verifier, "action": "evidence_verified", "evidence_id": eid, "verdict": verdict, "observed_sha256": observed_sha256, "at": now})
            self.db.execute("COMMIT")
        except Exception:
            self.db.execute("ROLLBACK")
            raise

    def set_progress(self, room_id: str, objective_id: str, actor: str, percent: int, note: str = "") -> None:
        room, oid = _text(room_id, "room_id", 128), _text(objective_id, "objective_id", 128)
        actor = _text(actor, "actor", 128)
        note = _text(note, "note", 1000) if note else ""
        if isinstance(percent, bool) or not isinstance(percent, int) or not 0 <= percent <= 99:
            raise ObjectiveError("progress_must_be_integer_0_to_99_completion_is_evidence_derived")
        self._require_objective(room, oid)
        self.db.execute("BEGIN IMMEDIATE")
        try:
            self._event(room, oid, actor, "progress_reported", {"percent": percent, "note": note})
            self._audit({"room_id": room, "objective_id": oid, "actor": actor, "action": "progress_reported", "percent": percent, "note": note, "at": float(self._clock())})
            self.db.execute("COMMIT")
        except Exception:
            self.db.execute("ROLLBACK")
            raise

    def _require_objective(self, room: str, oid: str) -> sqlite3.Row:
        row = self.db.execute("SELECT * FROM objectives WHERE room_id=? AND objective_id=?", (room, oid)).fetchone()
        if not row: raise ObjectiveError("objective_not_found_in_room")
        return row

    def _audit_supports_evidence(self, item: dict[str, Any], room: str, oid: str, creator: str) -> bool:
        # Database rows alone are not proof: both submission and verification
        # must be represented by events in the intact hash chain.
        self.verify_audit_chain()
        submitted = verified = False
        for row in self.db.execute("SELECT event_json FROM audit ORDER BY sequence"):
            event = json.loads(row["event_json"])
            if event.get("room_id") != room or event.get("objective_id") != oid:
                continue
            if (event.get("action") == "evidence_submitted"
                    and event.get("evidence_id") == item["evidence_id"]
                    and event.get("actor") == item["submitted_by"]
                    and event.get("sha256") == item["artifact_sha256"]):
                submitted = True
            if (event.get("action") == "evidence_verified"
                    and event.get("evidence_id") == item["evidence_id"]
                    and event.get("actor") == item["verified_by"]
                    and event.get("verdict") == "accepted"
                    and event.get("observed_sha256") == item["artifact_sha256"]):
                verified = True
        return bool(item["verdict"] == "accepted" and item["verified_by"]
                    and item["verified_by"] not in {item["submitted_by"], creator}
                    and submitted and verified)

    def get(self, room_id: str, objective_id: str) -> dict[str, Any]:
        room, oid = _text(room_id, "room_id", 128), _text(objective_id, "objective_id", 128)
        row = self._require_objective(room, oid)
        deps = [r[0] for r in self.db.execute("SELECT depends_on FROM dependencies WHERE room_id=? AND objective_id=? ORDER BY depends_on", (room, oid))]
        evidence = [dict(r) for r in self.db.execute("SELECT evidence_id,submitted_by,kind,artifact_sha256,artifact_uri,summary,submitted_at,verified_by,verdict,verification_note,verified_at FROM evidence WHERE room_id=? AND objective_id=? ORDER BY submitted_at,evidence_id", (room, oid))]
        for item in evidence:
            item["audit_verified"] = self._audit_supports_evidence(item, room, oid, row["created_by"])
        dep_states = {dep: self.get(room, dep)["state"] for dep in deps}
        accepted = any(item["audit_verified"] for item in evidence)
        blocked = [dep for dep, state in dep_states.items() if state != "completed"]
        has_progress = self.db.execute("SELECT 1 FROM progress_events WHERE room_id=? AND objective_id=? AND action='progress_reported' LIMIT 1", (room, oid)).fetchone()
        state = "completed" if accepted and not blocked else "blocked" if blocked else "in_progress" if evidence or has_progress else "open"
        events = [dict(r) for r in self.db.execute("SELECT actor,action,detail_json,created_at FROM progress_events WHERE room_id=? AND objective_id=? ORDER BY created_at", (room, oid))]
        for event in events: event["detail"] = json.loads(event.pop("detail_json"))
        progress = 100 if state == "completed" else max((e["detail"].get("percent", 0) for e in events if e["action"] == "progress_reported"), default=0)
        return {"objective_id": oid, "room_id": room, "title": row["title"], "description": row["description"],
                "created_by": row["created_by"], "dependencies": deps, "dependency_states": dep_states,
                "blocked_by": blocked, "state": state, "progress_percent": progress, "evidence": evidence, "events": events}

    def room_progress(self, room_id: str) -> dict[str, Any]:
        room = _text(room_id, "room_id", 128)
        objectives = [self.get(room, row[0]) for row in self.db.execute("SELECT objective_id FROM objectives WHERE room_id=? ORDER BY objective_id", (room,))]
        total = len(objectives)
        completed = sum(item["state"] == "completed" for item in objectives)
        return {"room_id": room, "total": total, "completed": completed, "remaining": total - completed,
                "progress_percent": round(100 * completed / total, 2) if total else 0.0, "objectives": objectives}

    def verify_audit_chain(self) -> dict[str, Any]:
        previous, count = "0" * 64, 0
        for row in self.db.execute("SELECT sequence,event_json,previous_hash,entry_hash FROM audit ORDER BY sequence"):
            if row["sequence"] != count + 1 or row["previous_hash"] != previous:
                raise EvidenceError("audit_chain_sequence_or_link_mismatch")
            payload = _json({"event": json.loads(row["event_json"]), "previous_hash": previous})
            expected = hashlib.sha256(payload.encode()).hexdigest()
            if expected != row["entry_hash"]: raise EvidenceError("audit_chain_hash_mismatch")
            previous, count = expected, count + 1
        return {"ok": True, "events": count, "head_hash": previous}
