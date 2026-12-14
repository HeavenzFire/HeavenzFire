#!/usr/bin/env python3
"""Create and verify deterministic SHA-256 inventories of a local project tree."""
from __future__ import annotations
import argparse
import hashlib
import json
import os
import re
import stat
import tempfile
from pathlib import Path, PurePosixPath
from typing import Any

SCHEMA = "heavenzfire.reproducibility.manifest.v1"
_HEX = re.compile(r"^[0-9a-f]{64}$")

class SnapshotError(ValueError):
    """Raised when a snapshot cannot be safely created or verified."""

def _relative_path(value: Any) -> str:
    if not isinstance(value, str) or not value or "\\" in value or "\x00" in value:
        raise SnapshotError("invalid_manifest_path")
    p = PurePosixPath(value)
    if p.is_absolute() or any(part in ("", ".", "..") for part in p.parts) or ":" in p.parts[0]:
        raise SnapshotError("unsafe_manifest_path")
    if p.as_posix() != value:
        raise SnapshotError("noncanonical_manifest_path")
    return value

def _walk(root: Path, excluded: Path | None = None) -> list[tuple[str, Path]]:
    if root.is_symlink() or not root.is_dir():
        raise SnapshotError("root_must_be_regular_directory")
    root = root.resolve(strict=True)
    excluded_resolved = excluded.resolve(strict=False) if excluded else None
    found: list[tuple[str, Path]] = []
    stack = [root]
    while stack:
        current = stack.pop()
        try:
            entries = sorted(os.scandir(current), key=lambda e: e.name, reverse=True)
        except OSError as exc:
            raise SnapshotError("directory_read_failed") from exc
        for entry in entries:
            path = Path(entry.path)
            if current == root and entry.name == ".git":
                continue
            if excluded_resolved is not None and path.resolve(strict=False) == excluded_resolved:
                continue
            if entry.is_symlink():
                raise SnapshotError("symlink_not_allowed")
            if entry.is_dir(follow_symlinks=False):
                if entry.name == "__pycache__":
                    continue
                stack.append(path)
            elif entry.is_file(follow_symlinks=False):
                found.append((path.relative_to(root).as_posix(), path))
            else:
                raise SnapshotError("non_regular_file_not_allowed")
    return sorted(found, key=lambda item: item[0])

def _digest_file(path: Path) -> tuple[int, str]:
    before = path.stat(follow_symlinks=False)
    if not stat.S_ISREG(before.st_mode):
        raise SnapshotError("source_not_regular_file")
    digest = hashlib.sha256()
    size = 0
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            size += len(chunk)
            digest.update(chunk)
    after = path.stat(follow_symlinks=False)
    if (before.st_ino, before.st_size, before.st_mtime_ns) != (after.st_ino, after.st_size, after.st_mtime_ns) or size != after.st_size:
        raise SnapshotError("source_changed_during_snapshot")
    return size, digest.hexdigest()

def create_manifest(root: str | Path, exclude: str | Path | None = None) -> dict[str, Any]:
    base = Path(root).expanduser()
    excluded = Path(exclude).expanduser() if exclude else None
    files = []
    for rel, path in _walk(base, excluded):
        size, digest = _digest_file(path)
        files.append({"path": rel, "size": size, "sha256": digest})
    return {"schema": SCHEMA, "algorithm": "sha256", "files": files}

def canonical_bytes(manifest: dict[str, Any]) -> bytes:
    return (json.dumps(manifest, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")

def write_manifest(root: str | Path, output: str | Path) -> dict[str, Any]:
    destination = Path(output).expanduser().resolve(strict=False)
    manifest = create_manifest(root, destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    payload = canonical_bytes(manifest)
    fd, temp_name = tempfile.mkstemp(prefix=f".{destination.name}.", suffix=".tmp", dir=destination.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(payload)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp_name, destination)
    except Exception:
        try:
            os.unlink(temp_name)
        except FileNotFoundError:
            pass
        raise
    return manifest

def verify_manifest(root: str | Path, manifest_path: str | Path) -> dict[str, Any]:
    base = Path(root).expanduser()
    manifest_file = Path(manifest_path).expanduser().resolve(strict=True)
    try:
        manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise SnapshotError("manifest_unreadable_or_invalid_json") from exc
    if not isinstance(manifest, dict) or set(manifest) != {"schema", "algorithm", "files"} or manifest.get("schema") != SCHEMA or manifest.get("algorithm") != "sha256" or not isinstance(manifest.get("files"), list):
        raise SnapshotError("unsupported_manifest_schema")
    expected: dict[str, tuple[int, str]] = {}
    for item in manifest["files"]:
        if not isinstance(item, dict) or set(item) != {"path", "size", "sha256"}:
            raise SnapshotError("invalid_manifest_entry")
        rel = _relative_path(item["path"])
        size, digest = item["size"], item["sha256"]
        if isinstance(size, bool) or not isinstance(size, int) or size < 0 or not isinstance(digest, str) or not _HEX.fullmatch(digest):
            raise SnapshotError("invalid_manifest_entry_values")
        if rel in expected:
            raise SnapshotError("duplicate_manifest_path")
        expected[rel] = (size, digest)
    actual = dict(_walk(base, manifest_file))
    if set(actual) != set(expected):
        missing = sorted(set(expected) - set(actual))
        extra = sorted(set(actual) - set(expected))
        raise SnapshotError(f"file_set_mismatch:missing={missing}:extra={extra}")
    for rel in sorted(expected):
        size, digest = _digest_file(actual[rel])
        if (size, digest) != expected[rel]:
            raise SnapshotError(f"content_mismatch:{rel}")
    return {"valid": True, "files": len(expected), "manifest_sha256": hashlib.sha256(canonical_bytes(manifest)).hexdigest()}

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    create = sub.add_parser("create", help="write a deterministic manifest")
    create.add_argument("--root", required=True)
    create.add_argument("--output", required=True)
    verify = sub.add_parser("verify", help="verify exact file set and content")
    verify.add_argument("--root", required=True)
    verify.add_argument("--manifest", required=True)
    args = parser.parse_args()
    try:
        if args.command == "create":
            result = write_manifest(args.root, args.output)
            print(json.dumps({"created": args.output, "files": len(result["files"]), "schema": SCHEMA}, sort_keys=True))
        else:
            print(json.dumps(verify_manifest(args.root, args.manifest), sort_keys=True))
        return 0
    except (SnapshotError, OSError) as exc:
        parser.exit(2, f"verification_failed: {exc}\n")

if __name__ == "__main__":
    raise SystemExit(main())
