#!/usr/bin/env python3
"""Run a disposable, offline clean-room recovery drill and emit bounded evidence."""
from __future__ import annotations
import argparse
import json
import platform
import shutil
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

from tools.recovery_bundle import create_bundle, inventory, restore_bundle, verify_bundle

def run_drill():
    started = time.perf_counter()
    with tempfile.TemporaryDirectory(prefix="hf-recovery-drill-") as temp:
        root = Path(temp)
        source = root / "synthetic-source"
        (source / "nested").mkdir(parents=True)
        (source / "README.fixture").write_text("synthetic recovery fixture\n", encoding="utf-8")
        (source / "nested" / "payload.bin").write_bytes(bytes(range(256)) * 4)
        (source / "empty-secret.env").write_text("excluded-fixture-only", encoding="utf-8")
        bundle = root / "independent-bundle"
        created = create_bundle(source, bundle)
        verified = verify_bundle(bundle)
        expected = inventory(source)
        shutil.rmtree(source)
        destination = root / "clean-room" / "restored"
        restored = restore_bundle(bundle, destination)
        actual = inventory(destination)
        if actual != expected:
            raise RuntimeError("clean-room content comparison failed")
        tampered = root / "tampered-copy"
        shutil.copytree(bundle, tampered)
        (tampered / "README.fixture").write_text("tampered", encoding="utf-8")
        try:
            verify_bundle(tampered)
        except ValueError:
            tamper_rejected = True
        else:
            raise RuntimeError("tampered bundle was accepted")
        elapsed_ms = round((time.perf_counter() - started) * 1000, 3)
        return {
            "schema": "heavenzfire.recovery-drill-evidence.v1",
            "observed_at_utc": datetime.now(timezone.utc).isoformat(),
            "environment": {
                "python": platform.python_version(),
                "implementation": platform.python_implementation(),
                "os": platform.system(),
                "os_release": platform.release(),
                "architecture": platform.machine(),
            },
            "fixture": "synthetic-only",
            "source_removed_before_restore": True,
            "backup_status": created["status"],
            "verification_status": verified["status"],
            "restore_status": restored["restore_status"],
            "restored_files": len(actual),
            "restored_bytes": sum(row["size"] for row in actual),
            "manifest_sha256": verified["manifest_sha256"],
            "tamper_rejected": tamper_rejected,
            "elapsed_ms": elapsed_ms,
            "limitations": [
                "synthetic fixture; not a full repository backup",
                "temporary local storage; not independent physical or cloud custody",
                "does not validate ACLs, ownership, timestamps, or service restart recovery",
            ],
        }

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    evidence = run_drill()
    rendered = json.dumps(evidence, sort_keys=True, indent=2) + "\n"
    if args.output:
        args.output.write_text(rendered, encoding="utf-8")
    print(rendered, end="")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
