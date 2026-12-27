"""Local-first, zero-telemetry image indexing and content-addressed cache.

The bridge uses only the Python standard library. It never opens a network
connection, executes image content, follows directory symlinks, or modifies
source files. The SQLite index is disposable; cached objects are verified by
SHA-256 before they are served or reused.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import sqlite3
import tempfile
import threading
import stat as stat_module
from contextlib import closing, contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Sequence

SCHEMA_VERSION = 1
CHUNK_SIZE = 1024 * 1024

# Extension is only a discovery hint. The file signature is authoritative.
SIGNATURES: tuple[tuple[bytes, bytes, str], ...] = (
    (b"\xff\xd8\xff", b"", "image/jpeg"),
    (b"\x89PNG\r\n\x1a\n", b"", "image/png"),
    (b"GIF87a", b"", "image/gif"),
    (b"GIF89a", b"", "image/gif"),
    (b"RIFF", b"WEBP", "image/webp"),
    (b"BM", b"", "image/bmp"),
    (b"II*\x00", b"", "image/tiff"),
    (b"MM\x00*", b"", "image/tiff"),
)


class OASISError(Exception):
    """Base exception for bridge failures."""


class UnsupportedImage(OASISError):
    """Raised when a file is not a supported raster image."""


class UnsafePath(OASISError):
    """Raised when a path escapes an explicitly configured library root."""


@dataclass(frozen=True, slots=True)
class ImageRecord:
    image_id: str
    sha256: str
    filename: str
    relative_path: str
    root_id: str
    media_type: str
    size_bytes: int
    modified_ns: int
    imported_at: str
    cache_path: str
    provenance: dict[str, object]


@dataclass(frozen=True, slots=True)
class IntegrityReport:
    checked: int
    valid: int
    missing: int
    corrupt: int
    repaired: int
    errors: tuple[str, ...]

    @property
    def healthy(self) -> bool:
        return self.valid == self.checked and self.repaired == self.missing + self.corrupt and not self.errors


class OASISBridge:
    """Index local images and maintain a verifiable SHA-256 object cache.

    Args:
        library_roots: Directories explicitly authorized for indexing.
        state_dir: Private directory for SQLite, cache objects, and staging.

    No path is inferred from the process working directory and no network
    client is created. Applications should expose this service only through
    their own authenticated local UI/API boundary.
    """

    def __init__(self, library_roots: Iterable[Path | str], state_dir: Path | str):
        roots = tuple(Path(p).expanduser().resolve(strict=True) for p in library_roots)
        if not roots:
            raise ValueError("at least one explicit library root is required")
        if any(not p.is_dir() for p in roots):
            raise ValueError("every library root must be an existing directory")
        if len(set(roots)) != len(roots):
            raise ValueError("duplicate library roots are not allowed")
        self.roots = roots
        self.state_dir = Path(state_dir).expanduser().resolve()
        self.cache_dir = self.state_dir / "cache" / "sha256"
        self.db_path = self.state_dir / "index.sqlite3"
        self._lock = threading.RLock()
        self.state_dir.mkdir(parents=True, exist_ok=True)
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.db_path, timeout=30, isolation_level=None)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA busy_timeout=30000")
        return db

    def _initialize(self) -> None:
        with closing(self._connect()) as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript("""
                CREATE TABLE IF NOT EXISTS meta (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS images (
                    image_id TEXT PRIMARY KEY,
                    sha256 TEXT NOT NULL UNIQUE,
                    filename TEXT NOT NULL,
                    relative_path TEXT NOT NULL,
                    root_id TEXT NOT NULL,
                    media_type TEXT NOT NULL,
                    size_bytes INTEGER NOT NULL CHECK(size_bytes >= 0),
                    modified_ns INTEGER NOT NULL,
                    imported_at TEXT NOT NULL,
                    cache_relpath TEXT NOT NULL,
                    provenance_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_images_filename ON images(filename COLLATE NOCASE);
                CREATE INDEX IF NOT EXISTS idx_images_path ON images(relative_path COLLATE NOCASE);
                CREATE INDEX IF NOT EXISTS idx_images_imported ON images(imported_at DESC);
                CREATE TABLE IF NOT EXISTS tags (
                    image_id TEXT NOT NULL REFERENCES images(image_id) ON DELETE CASCADE,
                    tag TEXT NOT NULL COLLATE NOCASE,
                    PRIMARY KEY(image_id, tag)
                );
                CREATE INDEX IF NOT EXISTS idx_tags_tag ON tags(tag COLLATE NOCASE);
            """)
            row = db.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()
            if row and int(row[0]) != SCHEMA_VERSION:
                raise OASISError(f"unsupported index schema {row[0]}; expected {SCHEMA_VERSION}")
            db.execute("INSERT OR IGNORE INTO meta(key,value) VALUES('schema_version',?)", (str(SCHEMA_VERSION),))
            db.execute("INSERT OR IGNORE INTO meta(key,value) VALUES('created_at',?)", (self._now(),))

    @staticmethod
    def _now() -> str:
        return datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")

    @staticmethod
    def _digest(path: Path) -> tuple[str, int]:
        digest = hashlib.sha256()
        size = 0
        with path.open("rb") as stream:
            while chunk := stream.read(CHUNK_SIZE):
                digest.update(chunk)
                size += len(chunk)
        return digest.hexdigest(), size

    @staticmethod
    def _media_type(path: Path) -> str:
        with path.open("rb") as stream:
            head = stream.read(16)
        for prefix, trailer, media_type in SIGNATURES:
            if head.startswith(prefix) and (not trailer or head[8:12] == trailer):
                return media_type
        raise UnsupportedImage(f"unsupported or invalid raster image signature: {path.name}")

    def _locate(self, path: Path | str) -> tuple[Path, Path, str]:
        candidate = Path(path).expanduser()
        if not candidate.is_absolute():
            raise UnsafePath("image paths must be absolute; choose a configured library root explicitly")
        # Do not follow a symlink supplied as the final file or any symlink in
        # the relative path. resolve() is used only for containment checking.
        current = candidate
        while current != current.parent:
            if current.is_symlink():
                raise UnsafePath("symlinks are not indexed")
            current = current.parent
        resolved = candidate.resolve(strict=True)
        if not resolved.is_file():
            raise UnsafePath("image path must resolve to a regular file")
        for index, root in enumerate(self.roots):
            try:
                resolved.relative_to(root)
                return resolved, root, f"root-{index}:{hashlib.sha256(str(root).encode()).hexdigest()[:12]}"
            except ValueError:
                continue
        raise UnsafePath("image is outside all configured library roots")

    def _cache_object(self, source: Path, digest: str) -> Path:
        destination = self.cache_dir / digest[:2] / digest
        # Refuse symlinked directory components so local attackers cannot redirect writes.
        for directory in (self.state_dir / "cache", self.cache_dir, destination.parent):
            if directory.is_symlink():
                raise OASISError(f"cache directory must not be a symlink: {directory}")
        destination.parent.mkdir(parents=True, exist_ok=True)
        for directory in (self.state_dir / "cache", self.cache_dir, destination.parent):
            if directory.is_symlink():
                raise OASISError(f"cache directory changed to a symlink: {directory}")
        if destination.is_symlink():
            destination.unlink()
        elif destination.exists():
            existing, _ = self._digest(destination)
            if existing == digest:
                return destination
            destination.unlink()
        fd, temporary_name = tempfile.mkstemp(prefix=f".{digest}.", suffix=".staging", dir=destination.parent)
        temporary = Path(temporary_name)
        try:
            with os.fdopen(fd, "wb") as target, source.open("rb") as origin:
                shutil.copyfileobj(origin, target, length=CHUNK_SIZE)
                target.flush()
                os.fsync(target.fileno())
            copied_digest, _ = self._digest(temporary)
            if copied_digest != digest:
                raise OASISError("source changed while caching; refusing inconsistent object")
            os.replace(temporary, destination)
            try:
                directory_fd = os.open(destination.parent, os.O_RDONLY)
                try:
                    os.fsync(directory_fd)
                finally:
                    os.close(directory_fd)
            except OSError:
                pass
            return destination
        finally:
            temporary.unlink(missing_ok=True)

    def ingest(self, path: Path | str) -> ImageRecord:
        source, root, root_id = self._locate(path)
        media_type = self._media_type(source)
        digest, size = self._digest(source)
        stat = source.stat()
        cache_path = self._cache_object(source, digest)
        relative = source.relative_to(root).as_posix()
        imported_at = self._now()
        source_location = {
            "root_id": root_id,
            "relative_path": relative,
            "filename": source.name,
            "size_bytes": size,
            "modified_ns": stat.st_mtime_ns,
            "observed_at": imported_at,
        }
        provenance = {
            "schema_version": 1,
            "method": "local-file-ingest",
            "source_root_id": root_id,
            "source_relative_path": relative,
            "source_filename": source.name,
            "source_size_bytes": size,
            "source_modified_ns": stat.st_mtime_ns,
            "content_sha256": digest,
            "media_type_detected_from_signature": media_type,
            "imported_at": imported_at,
            "sources": [source_location],
            "transformations": [],
        }
        image_id = f"img-{digest[:24]}"
        cache_relative = cache_path.relative_to(self.state_dir).as_posix()
        with self._lock, closing(self._connect()) as db:
            existing = db.execute("SELECT provenance_json FROM images WHERE sha256=?", (digest,)).fetchone()
            if existing:
                provenance = json.loads(existing[0])
                sources = provenance.setdefault("sources", [])
                if source_location not in sources:
                    sources.append(source_location)
            db.execute("""INSERT INTO images VALUES(?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT(sha256) DO UPDATE SET
                provenance_json=excluded.provenance_json""",
                (image_id, digest, source.name, relative, root_id, media_type, size,
                 stat.st_mtime_ns, imported_at, cache_relative,
                 json.dumps(provenance, sort_keys=True, separators=(",", ":"))))
        return self.get(image_id)

    def scan(self, roots: Sequence[Path | str] | None = None) -> list[ImageRecord]:
        """Index all supported images beneath selected configured roots."""
        selected = self.roots if roots is None else tuple(Path(p).expanduser().resolve(strict=True) for p in roots)
        if any(root not in self.roots for root in selected):
            raise UnsafePath("scan roots must be explicitly configured library roots")
        records: list[ImageRecord] = []
        for root in selected:
            for directory, dirnames, filenames in os.walk(root, followlinks=False):
                dirnames[:] = sorted(d for d in dirnames if not (Path(directory) / d).is_symlink())
                for filename in sorted(filenames):
                    candidate = Path(directory) / filename
                    if candidate.is_symlink() or not candidate.is_file():
                        continue
                    try:
                        records.append(self.ingest(candidate))
                    except (UnsupportedImage, OASISError, OSError):
                        continue
        return records

    @staticmethod
    def _record(row: sqlite3.Row, state_dir: Path) -> ImageRecord:
        return ImageRecord(
            image_id=row["image_id"], sha256=row["sha256"], filename=row["filename"],
            relative_path=row["relative_path"], root_id=row["root_id"], media_type=row["media_type"],
            size_bytes=row["size_bytes"], modified_ns=row["modified_ns"], imported_at=row["imported_at"],
            cache_path=str(state_dir / row["cache_relpath"]),
            provenance=json.loads(row["provenance_json"]),
        )

    def get(self, image_id: str) -> ImageRecord:
        with closing(self._connect()) as db:
            row = db.execute("SELECT * FROM images WHERE image_id=?", (image_id,)).fetchone()
        if row is None:
            raise KeyError(image_id)
        return self._record(row, self.state_dir)

    def search(self, query: str = "", *, media_type: str | None = None,
               tag: str | None = None, limit: int = 100, offset: int = 0) -> list[ImageRecord]:
        if not 1 <= limit <= 500 or offset < 0:
            raise ValueError("limit must be 1..500 and offset must be non-negative")
        clauses: list[str] = []
        params: list[object] = []
        if query.strip():
            needle = f"%{query.strip()}%"
            clauses.append("(i.filename LIKE ? COLLATE NOCASE OR i.relative_path LIKE ? COLLATE NOCASE OR i.sha256 LIKE ?)")
            params.extend((needle, needle, needle))
        if media_type:
            clauses.append("i.media_type=?")
            params.append(media_type)
        if tag:
            clauses.append("EXISTS (SELECT 1 FROM tags t WHERE t.image_id=i.image_id AND t.tag=? COLLATE NOCASE)")
            params.append(tag.strip())
        where = " WHERE " + " AND ".join(clauses) if clauses else ""
        params.extend((limit, offset))
        with closing(self._connect()) as db:
            rows = db.execute(f"SELECT i.* FROM images i{where} ORDER BY i.filename COLLATE NOCASE, i.sha256 LIMIT ? OFFSET ?", params).fetchall()
        return [self._record(row, self.state_dir) for row in rows]

    def tag(self, image_id: str, tag: str) -> None:
        normalized = " ".join(tag.split())
        if not normalized or len(normalized) > 64 or any(ord(c) < 32 for c in normalized):
            raise ValueError("tag must be 1..64 printable characters")
        with closing(self._connect()) as db:
            if not db.execute("SELECT 1 FROM images WHERE image_id=?", (image_id,)).fetchone():
                raise KeyError(image_id)
            db.execute("INSERT OR IGNORE INTO tags(image_id,tag) VALUES(?,?)", (image_id, normalized))

    def wall(self, *, limit: int = 60, offset: int = 0, tag: str | None = None) -> list[ImageRecord]:
        """Return a deterministic page for an in-room image-wall UI."""
        return self.search(tag=tag, limit=limit, offset=offset)

    def verify_cache(self, *, repair: bool = False) -> IntegrityReport:
        checked = valid = missing = corrupt = repaired = 0
        errors: list[str] = []
        with closing(self._connect()) as db:
            rows = db.execute("SELECT * FROM images ORDER BY sha256").fetchall()
        for row in rows:
            checked += 1
            cache_path = self.state_dir / row["cache_relpath"]
            try:
                if cache_path.is_symlink():
                    corrupt += 1
                    if repair:
                        try:
                            self._repair_row(row)
                            repaired += 1
                            valid += 1
                        except OASISError as exc:
                            errors.append(f"{row['image_id']}: {exc}")
                    continue
                if not cache_path.is_file():
                    missing += 1
                    if repair:
                        try:
                            self._repair_row(row)
                            repaired += 1
                            valid += 1
                        except OASISError as exc:
                            errors.append(f"{row['image_id']}: {exc}")
                    continue
                digest, size = self._digest(cache_path)
                if digest != row["sha256"] or size != row["size_bytes"]:
                    corrupt += 1
                    if repair:
                        try:
                            self._repair_row(row)
                            repaired += 1
                            valid += 1
                        except OASISError as exc:
                            errors.append(f"{row['image_id']}: {exc}")
                else:
                    valid += 1
            except OSError as exc:
                errors.append(f"{row['image_id']}: {type(exc).__name__}: {exc}")
        return IntegrityReport(checked, valid, missing, corrupt, repaired, tuple(errors))

    @contextmanager
    def open_verified(self, image_id: str):
        """Yield a verified open file handle, avoiding path-check/open races.

        The caller must consume this handle rather than reopening the path.
        O_NOFOLLOW is used where the platform provides it.
        """
        record = self.get(image_id)
        path = Path(record.cache_path)
        if path.is_symlink():
            raise OASISError(f"cache object is a symlink: {image_id}")
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
        try:
            opened = os.fstat(fd)
            current = os.stat(path, follow_symlinks=False)
            if not stat_module.S_ISREG(opened.st_mode) or stat_module.S_ISLNK(current.st_mode):
                raise OASISError(f"cache object is not a regular file: {image_id}")
            if (opened.st_dev, opened.st_ino) != (current.st_dev, current.st_ino):
                raise OASISError(f"cache object changed while opening: {image_id}")
            with os.fdopen(fd, "rb") as stream:
                fd = -1
                digest = hashlib.sha256()
                size = 0
                while chunk := stream.read(CHUNK_SIZE):
                    digest.update(chunk)
                    size += len(chunk)
                if digest.hexdigest() != record.sha256 or size != record.size_bytes:
                    raise OASISError(f"cache integrity check failed: {image_id}")
                stream.seek(0)
                yield stream
        finally:
            if fd >= 0:
                os.close(fd)

    def _repair_row(self, row: sqlite3.Row) -> None:
        relative = Path(row["relative_path"])
        for root in self.roots:
            source = root / relative
            try:
                resolved, actual_root, root_id = self._locate(source)
                if root_id != row["root_id"]:
                    continue
                digest, size = self._digest(resolved)
                if digest != row["sha256"] or size != row["size_bytes"]:
                    continue
                self._cache_object(resolved, digest)
                return
            except (OSError, OASISError):
                continue
        raise OASISError(f"no unchanged source available to repair {row['image_id']}")

    def stats(self) -> dict[str, int]:
        with closing(self._connect()) as db:
            count, total = db.execute("SELECT COUNT(*), COALESCE(SUM(size_bytes),0) FROM images").fetchone()
            tags = db.execute("SELECT COUNT(*) FROM tags").fetchone()[0]
        return {"images": int(count), "source_bytes": int(total), "tag_assignments": int(tags)}

    def export_manifest(self) -> dict[str, object]:
        records: list[ImageRecord] = []
        offset = 0
        while True:
            page = self.search(limit=500, offset=offset)
            records.extend(page)
            if len(page) < 500:
                break
            offset += len(page)
        # Manifest intentionally excludes absolute machine paths and user data.
        return {
            "schema_version": SCHEMA_VERSION,
            "generated_at": self._now(),
            "telemetry": False,
            "network_access": False,
            "images": [
                {"image_id": r.image_id, "sha256": r.sha256, "filename": r.filename,
                 "relative_path": r.relative_path, "media_type": r.media_type,
                 "size_bytes": r.size_bytes, "provenance": r.provenance}
                for r in records
            ],
        }
