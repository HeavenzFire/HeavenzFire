#!/usr/bin/env python3
"""Verify evidence-packet metadata, test outcomes, and artifact SHA-256 values."""
import argparse
import hashlib
import json
import re
from pathlib import Path

SHA = re.compile(r"^[0-9a-f]{64}$")
COMMIT = re.compile(r"^[0-9a-f]{40}$")
REQUIRED = ("repository", "branch", "commit", "run_id", "test_command", "exit_code", "test_counts", "artifacts")
COUNT_KEYS = ("defined", "executed", "passed", "failed", "skipped", "not_run")


def _nonempty_string(value):
    return isinstance(value, str) and bool(value.strip())


def verify(manifest, root):
    errors = []
    if not isinstance(manifest, dict):
        return {"pass": False, "errors": ["invalid:manifest"]}
    for field in REQUIRED:
        if field not in manifest:
            errors.append(f"missing:{field}")
    if errors:
        return {"pass": False, "errors": errors}

    for field in ("repository", "branch", "run_id", "test_command"):
        if not _nonempty_string(manifest[field]):
            errors.append(f"invalid:{field}")
    if not isinstance(manifest["commit"], str) or not COMMIT.fullmatch(manifest["commit"]):
        errors.append("invalid:commit")

    exit_code = manifest["exit_code"]
    if isinstance(exit_code, bool) or not isinstance(exit_code, int):
        errors.append("invalid:exit_code")
    elif exit_code != 0:
        errors.append("failed:test_command_exit_code")

    counts = manifest["test_counts"]
    if not isinstance(counts, dict) or any(
        key not in counts or isinstance(counts[key], bool)
        or not isinstance(counts[key], int) or counts[key] < 0
        for key in COUNT_KEYS
    ):
        errors.append("invalid:test_counts")
    else:
        if counts["executed"] != counts["passed"] + counts["failed"] + counts["skipped"]:
            errors.append("inconsistent:executed_counts")
        if counts["defined"] != counts["executed"] + counts["not_run"]:
            errors.append("inconsistent:defined_counts")
        if counts["failed"] != 0:
            errors.append("failed:test_counts")

    artifacts = manifest["artifacts"]
    if not isinstance(artifacts, list) or not artifacts:
        errors.append("invalid:artifacts")
        artifacts = []

    checked = []
    root_path = Path(root).resolve()
    for index, item in enumerate(artifacts):
        if not isinstance(item, dict):
            errors.append(f"invalid:artifact:{index}")
            continue
        rel = item.get("path")
        expected = item.get("sha256")
        if not _nonempty_string(rel):
            errors.append(f"invalid:artifact_path:{index}")
            continue
        relative_path = Path(rel)
        if relative_path.is_absolute() or ".." in relative_path.parts:
            errors.append(f"unsafe:path:{rel}")
            continue
        if not isinstance(expected, str) or not SHA.fullmatch(expected):
            errors.append(f"invalid:sha256:{rel}")
            continue
        path = (root_path / relative_path).resolve()
        if root_path not in path.parents:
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
