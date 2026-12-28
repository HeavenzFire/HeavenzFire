# Deterministic Recovery Bundle v1

**Status:** initial reference implementation and focused tests; not yet independently audited or production-qualified.

## Commands

Run from the repository root with Python 3.11+:

    python tools/recovery_bundle.py create <source-directory> <new-bundle-directory>
    python tools/recovery_bundle.py verify <bundle-directory>
    python tools/recovery_bundle.py restore <bundle-directory> <new-empty-destination>
    python -m unittest discover -s tests -p "test_recovery_bundle.py" -v

The bundle and restore destinations must not already exist. The tool creates a sibling staging directory, verifies copied bytes, and reserves the final destination with exclusive directory creation. It never intentionally replaces an existing destination. If publication is interrupted after destination reservation, partial output is retained for operator inspection; do not delete it until evidence is captured.

## Manifest and integrity

The manifest uses canonical UTF-8 JSON (sorted keys, compact separators, no NaN) and SHA-256. Each included file has a normalized relative POSIX path, byte length, and content digest. Entries are sorted; totals are derived. The manifest digest covers schema, exclusion policy, entries, and totals. Rebuilding from the same file bytes and paths produces the same digest.

Verification checks schema, manifest digest, totals, path safety, duplicate/case-fold collisions, symlinks, missing files, changed bytes, and unexpected files. Verification is observational: it does not repair the bundle.

## Exclusions and privacy

The initial default policy excludes .git, common caches, node_modules, .env*, names containing credentials or secret, and common private-key/container extensions (.pem, .key, .p12, .pfx). This is a conservative filename policy, not a secret scanner and not a guarantee that sensitive data is absent. Review the source and resulting manifest before storing a bundle. No cloud upload or telemetry is implemented.

## Restore safety

Restore first verifies the independent bundle, copies only listed files into a fresh sibling staging directory, re-inventories and verifies the staged bytes, then reserves and publishes to a previously absent destination. Existing destinations are refused. The source bundle is not modified.

## Clean-room drill procedure

1. Create a disposable fixture containing text, nested paths, and binary bytes.
2. Create the bundle in a separate directory and record the manifest digest and file/byte totals.
3. Verify the bundle.
4. Make the original fixture unavailable (for a test fixture, remove it inside the temporary test harness only).
5. Restore from the independent bundle into a previously absent destination.
6. Verify file contents and hashes, record duration and environment, then retain the test output.
7. Repeat after deliberate bundle tampering and confirm verification fails without altering the bundle.

The automated test suite exercises the first six steps in a temporary directory. It is not proof of a full repository backup, external/offline media custody, Windows ACL fidelity, empty-directory preservation, service restart recovery, or a real operator-led disaster drill.

## Known limitations / production gates

- No signatures, signing-key custody, encryption-at-rest, retention policy, media rotation, or independent storage provider.
- No preservation of ACLs, ownership, timestamps, extended attributes, hard links, sparse-file metadata, or empty directories.
- Filename exclusions are not a content-aware secret scanner; inspect source and manifests.
- No explicit approval workflow, backup scheduling, incremental/deduplicated storage, or RPO/RTO measurement.
- Filesystem races and platform-specific reparse-point behavior require deeper Windows/Linux testing and review.
- A matching SHA-256 manifest establishes byte consistency with that manifest, not trusted origin or semantic correctness.

Do not label this implementation enterprise production-ready until cross-platform CI, secret-scanning review, independent storage verification, restore interruption tests, operator drill evidence, and independent security review are complete.
