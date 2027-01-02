"""Small local persistent memory for Sophia and Ada; SQLite only, no network."""
from __future__ import annotations
import os
import sqlite3
import threading
import time
from pathlib import Path

DEFAULT_DB = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "HeavenzFire" / "Avatars" / "minds.sqlite3"
_LOCK = threading.RLock()

class AvatarMemory:
    def __init__(self, persona: str, db_path: str | os.PathLike = DEFAULT_DB, max_items: int = 500):
        self.persona = "".join(c for c in persona.lower() if c.isalnum() or c in "-_")[:40]
        if not self.persona:
            raise ValueError("persona is required")
        self.db_path = Path(db_path)
        self.max_items = max(50, min(int(max_items), 2000))
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                persona TEXT NOT NULL,
                kind TEXT NOT NULL,
                content TEXT NOT NULL,
                created REAL NOT NULL
            )""")
            db.execute("CREATE INDEX IF NOT EXISTS ix_memories_persona_id ON memories(persona,id DESC)")

    def _connect(self):
        db = sqlite3.connect(str(self.db_path), timeout=3)
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA synchronous=NORMAL")
        db.execute("PRAGMA busy_timeout=3000")
        return db

    def remember(self, content: str, kind: str = "fact") -> int:
        value = " ".join(str(content).split())[:2000]
        if not value:
            return 0
        with _LOCK, self._connect() as db:
            cur = db.execute("INSERT INTO memories(persona,kind,content,created) VALUES(?,?,?,?)",
                             (self.persona, str(kind)[:32], value, time.time()))
            db.execute("""DELETE FROM memories WHERE persona=? AND id NOT IN
                          (SELECT id FROM memories WHERE persona=? ORDER BY id DESC LIMIT ?)""",
                       (self.persona, self.persona, self.max_items))
            return int(cur.lastrowid)

    def recall(self, limit: int = 8, query: str = "") -> list[str]:
        limit = max(1, min(int(limit), 20))
        with _LOCK, self._connect() as db:
            if query.strip():
                rows = db.execute("""SELECT content FROM memories
                    WHERE persona=? AND content LIKE ? ORDER BY id DESC LIMIT ?""",
                    (self.persona, "%" + query.strip()[:80] + "%", limit)).fetchall()
            else:
                rows = db.execute("""SELECT content FROM memories
                    WHERE persona=? ORDER BY id DESC LIMIT ?""",
                    (self.persona, limit)).fetchall()
        return [r[0] for r in reversed(rows)]

    def remember_exchange(self, user_text: str, avatar_text: str) -> None:
        if user_text.strip():
            self.remember("Heard: " + user_text, "dialogue")
        if avatar_text.strip():
            self.remember("Said: " + avatar_text, "dialogue")
