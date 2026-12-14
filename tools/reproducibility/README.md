# Reproducibility snapshots

This tool creates a deterministic inventory of a local project tree and verifies the exact file set and each file's SHA-256 digest. It uses only the Python standard library.

## Create and verify

From the repository root:

```powershell
python tools/reproducibility_snapshot.py create --root . --output .heavenzfire/reproducibility.manifest.json
python tools/reproducibility_snapshot.py verify --root . --manifest .heavenzfire/reproducibility.manifest.json
python -m unittest tests.test_reproducibility_snapshot -v
```

The manifest excludes itself, the root `.git` directory, and `__pycache__` directories. File paths are sorted and encoded as canonical UTF-8 JSON with sorted keys and compact separators. No timestamps, machine paths, usernames, or random identifiers enter the manifest. Creation writes a temporary file, flushes it, and atomically replaces the destination.

## Safety and interpretation

- Symbolic links and non-regular filesystem entries are rejected; traversal and noncanonical manifest paths are rejected.
- Verification fails on missing files, extra files, changed bytes, duplicate entries, invalid digests, malformed JSON, or unsupported schemas.
- A file changing during a read is rejected rather than silently attested.
- SHA-256 provides content identity and detects accidental modification relative to a trusted manifest. **This manifest is not signed** and cannot prove who created it or prevent an attacker who can replace both the files and manifest from forging a new matching snapshot.
- This is an inventory/verification tool, not a backup engine, restore mechanism, or proof of application behavior. Keep the manifest in a separately controlled location when using it as an audit reference.
- Concurrent writers to existing CANOPY/ROOTKEEPER JSONL ledgers are not made safe by this tool; those services need a single-writer/locking policy and separate restore drills.

## Scope

The tool is intentionally offline, read-only during verification, has no network access, and does not execute project code. It is suitable for repeatable evidence capture before/after a deployment, migration, or recovery drill.
