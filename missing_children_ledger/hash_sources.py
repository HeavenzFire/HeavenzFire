#!/usr/bin/env python3
"""Build a source-content SHA-256 manifest from locally captured source bytes.

Expected capture layout: missing_children_ledger/snapshots/<SOURCE_ID>.source
This tool never hashes metadata as a substitute for source content and never
downloads sources. Missing originals remain explicitly unhashed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any


def build_manifest(sources: list[dict[str, Any]], snapshot_dir: Path) -> dict[str, Any]:
    root = snapshot_dir.resolve()
    records = []
    for source in sorted(sources, key=lambda item: item["source_id"]):
        source_id = source["source_id"]
        path = snapshot_dir / f"{source_id}.source"
        if path.exists():
            resolved = path.resolve()
            if resolved.parent != root or not resolved.is_file():
                raise ValueError(f"Unsafe snapshot path for {source_id}")
            digest = hashlib.sha256(resolved.read_bytes()).hexdigest()
            records.append({
                "source_id": source_id,
                "source_url": source["url"],
                "snapshot_file": path.name,
                "byte_count": resolved.stat().st_size,
                "content_sha256": digest,
                "status": "hashed_original_bytes",
                "reason": None,
            })
        else:
            records.append({
                "source_id": source_id,
                "source_url": source["url"],
                "snapshot_file": None,
                "byte_count": None,
                "content_sha256": None,
                "status": "missing_original_bytes",
                "reason": "No locally captured original source bytes; metadata fingerprint is not a content hash.",
            })
    hashed = sum(record["content_sha256"] is not None for record in records)
    return {
        "schema": "heavenzfire.source-content-hash-manifest.v1",
        "hash_algorithm": "SHA-256",
        "metadata_hashes_are_content_hashes": False,
        "counts": {
            "expected": len(records),
            "hashed": hashed,
            "missing_or_unhashed": len(records) - hashed,
        },
        "sources": records,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", type=Path, default=Path(__file__).parent / "data" / "sources.json")
    parser.add_argument("--snapshots", type=Path, default=Path(__file__).parent / "snapshots")
    parser.add_argument("--output", type=Path, default=Path(__file__).parent / "data" / "content-hash-manifest.json")
    args = parser.parse_args()
    sources = json.loads(args.sources.read_text(encoding="utf-8"))
    manifest = build_manifest(sources, args.snapshots)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    temp = args.output.with_suffix(args.output.suffix + ".tmp")
    temp.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    temp.replace(args.output)
    counts = manifest["counts"]
    print(f"expected={counts['expected']} hashed={counts['hashed']} missing_or_unhashed={counts['missing_or_unhashed']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
