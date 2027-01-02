#!/usr/bin/env python3
"""Deterministic, offline recovery bundles with fail-closed verification."""
from __future__ import annotations
import argparse, hashlib, json, os, shutil, tempfile
from pathlib import Path, PurePosixPath

SCHEMA = "heavenzfire.recovery-manifest.v1"
MANIFEST = "recovery-manifest.json"
EXCLUSIONS = [".git/**", "**/__pycache__/**", "**/.pytest_cache/**", "**/node_modules/**",
              "**/.env*", "**/*credentials*", "**/*secret*", "**/*.pem", "**/*.key",
              "**/*.p12", "**/*.pfx"]

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                      allow_nan=False).encode("utf-8")

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def safe_relative(raw):
    p = PurePosixPath(raw)
    if (not raw or p.is_absolute() or "\\" in raw or "\x00" in raw or
            any(part in ("", ".", "..") for part in p.parts) or
            (p.parts and ":" in p.parts[0])):
        raise ValueError("unsafe manifest path: " + repr(raw))
    return p

def excluded(rel):
    parts = [part.casefold() for part in rel.split("/")]
    name = parts[-1]
    return (any(p in {".git", "__pycache__", ".pytest_cache", "node_modules"} for p in parts)
            or name.startswith(".env") or "credentials" in name or "secret" in name
            or Path(name).suffix in {".pem", ".key", ".p12", ".pfx"})

def inventory(root):
    root = Path(root).resolve(strict=True)
    if not root.is_dir():
        raise ValueError("source must be a directory")
    rows, folded = [], set()
    for path in sorted(root.rglob("*"), key=lambda p: p.relative_to(root).as_posix()):
        rel = path.relative_to(root).as_posix()
        safe_relative(rel)
        if path.is_symlink():
            raise ValueError("symlink/reparse-point unsupported: " + rel)
        if excluded(rel) or path.is_dir():
            continue
        if not path.is_file():
            raise ValueError("unsupported filesystem entry: " + rel)
        key = rel.casefold()
        if key in folded:
            raise ValueError("case-folding path collision: " + rel)
        folded.add(key)
        rows.append({"path": rel, "size": path.stat().st_size, "sha256": digest(path)})
    return rows

def build_manifest(entries):
    entries = sorted(entries, key=lambda e: e["path"])
    payload = {"schema": SCHEMA, "exclusion_policy": EXCLUSIONS, "entries": entries,
               "totals": {"files": len(entries), "bytes": sum(e["size"] for e in entries)}}
    return {**payload, "manifest_sha256": hashlib.sha256(canonical(payload)).hexdigest()}

def verify_bundle(bundle):
    original = Path(bundle)
    if original.is_symlink():
        raise ValueError("bundle root symlink unsupported")
    root = original.resolve(strict=True)
    if not root.is_dir():
        raise ValueError("bundle must be a directory")
    mp = root / MANIFEST
    if mp.is_symlink() or not mp.is_file():
        raise ValueError("manifest missing or unsafe")
    manifest = json.loads(mp.read_text(encoding="utf-8"))
    if not isinstance(manifest, dict) or manifest.get("schema") != SCHEMA:
        raise ValueError("unsupported manifest schema")
    entries = manifest.get("entries")
    if not isinstance(entries, list):
        raise ValueError("manifest entries must be a list")
    seen, normalized = set(), []
    for entry in entries:
        if not isinstance(entry, dict) or set(entry) != {"path", "size", "sha256"}:
            raise ValueError("invalid manifest entry shape")
        if (not isinstance(entry["path"], str) or type(entry["size"]) is not int
                or entry["size"] < 0 or not isinstance(entry["sha256"], str)
                or len(entry["sha256"]) != 64
                or any(c not in "0123456789abcdef" for c in entry["sha256"])):
            raise ValueError("invalid manifest path, size, or SHA-256")
        rel = safe_relative(entry["path"])
        key = rel.as_posix().casefold()
        if key in seen:
            raise ValueError("duplicate or case-colliding manifest path")
        seen.add(key)
        normalized.append((entry, rel))
    expected = build_manifest(entries)
    if manifest != expected:
        raise ValueError("manifest digest, ordering, or totals mismatch")
    for entry, rel in normalized:
        target, current = root.joinpath(*rel.parts), root
        for part in rel.parts:
            current = current / part
            if current.is_symlink():
                raise ValueError("symlink in bundle path: " + entry["path"])
        if not target.is_file() or target.stat().st_size != entry["size"] or digest(target) != entry["sha256"]:
            raise ValueError("bundle content mismatch: " + entry["path"])
    all_paths = list(root.rglob("*"))
    if any(p.is_symlink() for p in all_paths):
        raise ValueError("symlink found in bundle")
    actual = {p.relative_to(root).as_posix() for p in all_paths if p.is_file() and p.name != MANIFEST}
    if actual != {e["path"] for e in entries}:
        raise ValueError("unexpected or missing bundle files")
    return {"status": "verified", "files": len(entries), "bytes": expected["totals"]["bytes"],
            "manifest_sha256": expected["manifest_sha256"]}

def publish_no_replace(staging, destination):
    destination.mkdir()  # exclusive reservation; never replace existing path
    for child in staging.iterdir():
        child.rename(destination / child.name)
    staging.rmdir()

def create_bundle(source, bundle):
    source, bundle = Path(source).resolve(strict=True), Path(bundle).absolute()
    if bundle.exists() or bundle.is_symlink():
        raise FileExistsError("bundle destination already exists")
    entries = inventory(source)
    bundle.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix="." + bundle.name + ".staging-", dir=bundle.parent))
    try:
        for entry in entries:
            rel = safe_relative(entry["path"])
            target = staging.joinpath(*rel.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source.joinpath(*rel.parts), target)
            if target.stat().st_size != entry["size"] or digest(target) != entry["sha256"]:
                raise IOError("copy verification failed: " + entry["path"])
        with (staging / MANIFEST).open("xb") as stream:
            stream.write(json.dumps(build_manifest(entries), sort_keys=True, indent=2,
                                    ensure_ascii=False).encode("utf-8") + b"\n")
            stream.flush()
            os.fsync(stream.fileno())
        verify_bundle(staging)
        publish_no_replace(staging, bundle)
        return verify_bundle(bundle)
    except Exception:
        if staging.exists():
            shutil.rmtree(staging, ignore_errors=True)
        raise

def restore_bundle(bundle, destination):
    result = verify_bundle(bundle)
    bundle, destination = Path(bundle), Path(destination).absolute()
    if destination.exists() or destination.is_symlink():
        raise FileExistsError("restore destination exists; refusing overwrite")
    destination.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix="." + destination.name + ".restore-", dir=destination.parent))
    try:
        manifest = json.loads((bundle / MANIFEST).read_text(encoding="utf-8"))
        for entry in manifest["entries"]:
            rel = safe_relative(entry["path"])
            target = staging.joinpath(*rel.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(bundle.joinpath(*rel.parts), target)
        if inventory(staging) != manifest["entries"]:
            raise IOError("post-write restore verification failed")
        publish_no_replace(staging, destination)
        if inventory(destination) != manifest["entries"]:
            raise IOError("published destination verification failed")
        return {**result, "restore_status": "completed", "destination": str(destination)}
    except Exception:
        # Preserve partial destination/staging state for operator inspection.
        raise

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    c = sub.add_parser("create"); c.add_argument("source", type=Path); c.add_argument("bundle", type=Path)
    v = sub.add_parser("verify"); v.add_argument("bundle", type=Path)
    r = sub.add_parser("restore"); r.add_argument("bundle", type=Path); r.add_argument("destination", type=Path)
    args = parser.parse_args()
    if args.command == "create": result = create_bundle(args.source, args.bundle)
    elif args.command == "verify": result = verify_bundle(args.bundle)
    else: result = restore_bundle(args.bundle, args.destination)
    print(json.dumps(result, sort_keys=True))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
