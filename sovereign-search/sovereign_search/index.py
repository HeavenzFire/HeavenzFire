"""On-device SQLite FTS5 index. Search queries are never persisted."""
from __future__ import annotations

import sqlite3
from pathlib import Path

from .models import SearchDocument, SearchHit


class LocalIndex:
    def __init__(self, database_path: str | Path = ":memory:") -> None:
        self.connection = sqlite3.connect(str(database_path))
        self.connection.row_factory = sqlite3.Row
        self.connection.execute("PRAGMA foreign_keys = ON")
        try:
            self.connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS documents (
                    id INTEGER PRIMARY KEY,
                    url TEXT NOT NULL UNIQUE,
                    title TEXT NOT NULL,
                    body TEXT NOT NULL,
                    source TEXT NOT NULL,
                    retrieved_at TEXT NOT NULL,
                    content_sha256 TEXT NOT NULL
                );
                CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts
                    USING fts5(title, body, content='documents', content_rowid='id');
                CREATE TRIGGER IF NOT EXISTS documents_ai AFTER INSERT ON documents BEGIN
                    INSERT INTO documents_fts(rowid, title, body)
                    VALUES (new.id, new.title, new.body);
                END;
                CREATE TRIGGER IF NOT EXISTS documents_ad AFTER DELETE ON documents BEGIN
                    INSERT INTO documents_fts(documents_fts, rowid, title, body)
                    VALUES ('delete', old.id, old.title, old.body);
                END;
                CREATE TRIGGER IF NOT EXISTS documents_au AFTER UPDATE ON documents BEGIN
                    INSERT INTO documents_fts(documents_fts, rowid, title, body)
                    VALUES ('delete', old.id, old.title, old.body);
                    INSERT INTO documents_fts(rowid, title, body)
                    VALUES (new.id, new.title, new.body);
                END;
                """
            )
        except sqlite3.OperationalError as exc:
            self.connection.close()
            raise RuntimeError("SQLite FTS5 is required for Sovereign Search") from exc

    def upsert(self, document: SearchDocument) -> None:
        self.connection.execute(
            """
            INSERT INTO documents(url,title,body,source,retrieved_at,content_sha256)
            VALUES(?,?,?,?,?,?)
            ON CONFLICT(url) DO UPDATE SET
              title=excluded.title, body=excluded.body, source=excluded.source,
              retrieved_at=excluded.retrieved_at, content_sha256=excluded.content_sha256
            """,
            (document.url, document.title, document.text, document.source,
             document.retrieved_at, document.content_sha256),
        )
        self.connection.commit()

    def search(self, query: str, limit: int = 10) -> list[SearchHit]:
        if not query.strip():
            return []
        if not 1 <= limit <= 50:
            raise ValueError("limit must be between 1 and 50")
        try:
            rows = self.connection.execute(
                """
                SELECT d.url, d.title,
                       snippet(documents_fts, 1, '[', ']', ' … ', 18) AS excerpt,
                       bm25(documents_fts, 5.0, 1.0) AS rank,
                       d.source, d.retrieved_at, d.content_sha256
                FROM documents_fts
                JOIN documents d ON d.id = documents_fts.rowid
                WHERE documents_fts MATCH ?
                ORDER BY rank ASC, d.url ASC
                LIMIT ?
                """,
                (query, limit),
            ).fetchall()
        except sqlite3.OperationalError as exc:
            raise ValueError(f"Invalid full-text query: {exc}") from exc
        return [
            SearchHit(row["url"], row["title"], row["excerpt"], float(-row["rank"]),
                      row["source"], row["retrieved_at"], row["content_sha256"])
            for row in rows
        ]

    def close(self) -> None:
        self.connection.close()
