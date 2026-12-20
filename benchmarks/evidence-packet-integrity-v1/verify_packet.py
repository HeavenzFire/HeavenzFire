#!/usr/bin/env python3
"""Verify required evidence-packet fields, test-count arithmetic and artifact SHA-256."""
import argparse
import hashlib
import json
import re
from pathlib import Path

SHA = re.compile(r"^[0-9a-f]{64}$")
COMMIT = re.compile(r"^[0-9a-f]{40}$")
REQUIRED = ("repository", "branch", "commit", "run_id", "test_command", "exit_code", "test_counts", "artifacts")


def verify(manifest, root):
    errors = []
    for field in REQUIRED:
        if field not in manifest:
            errors.append(f"missing:{field}")
    if errors:
        return {"pass": False, "errors": errors}
    if not COMMIT.fullmatch(str(manifest["commit"])):
        errors.append("invalid:commit")
    counts = manifest["test_counts"]
    keys = ("defined", "executed", "passed", "failed", "skipped", "not_run")
    if not isinstance(counts, dict) or any(k not in counts or not isinstance(counts[k], int) or counts[k] < 0 for k in keys):
        errors.append("invalid:test_counts")
    else:
        if counts["executed"] != counts["passed"] + counts["failed"] + counts["skipped"]:
            errors.append("inconsistent:executed_counts")
        if counts["defined"] != counts["executed"] + counts["not_run"]:
            errors.append("inconsistent:defined_counts")
    checked = []
    for item in manifest["artifacts"]:
        rel = item.get("path", "")
        expected = item.get("sha256", "")
        path = (root / rel).resolve()
        if not SHA.fullmatch(expected):
            errors.append(f"invalid:sha256:{rel}")
            continue
        if root.resolve() not in path.parents:
            errors.append(f"unsafe:path:{rel}")
            continue
        if not path.is_file():
            errors.append(f"missing:artifact:{rel}")
            continue
        actual = hashlib.sha256(path.read_bytes()).hexdigest()
        checked.append({"path": rel, "sha256": actual, "pass": actual == expected})
        if actual != expected:
            errors.append(f"hash_mismatch:{rel}")
    return {"pass": not errors, "errors": errors, "artifacts_checked": checked}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest")
    args = parser.parse_args()
    path = Path(args.manifest).resolve()
    result = verify(json.loads(path.read_text(encoding="utf-8")), path.parent)
    print(json.dumps(result, sort_keys=True, separators=(",", ":")))
    raise SystemExit(0 if result["pass"] else 1)


if __name__ == "__main__":
    main()
