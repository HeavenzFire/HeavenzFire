# Deterministic Recovery Bundle v1

**Status:** initial reference implementation and focused tests; not yet independently audited or production-qualified.

## Commands

Run from the repository root with Python 3.11+:

    python tools/recovery_bundle.py create <source-directory> <new-bundle-directory>
    python tools/recovery_bundle.py verify <bundle-directory>
    python tools/recovery_bundle.py restore <bundle-directory> <new-empty-destination>
    python -m unittest discover -s tests -p "test_recovery_bundle.py" -v
    python tools/recovery_drill.py --output recovery-drill-evidence.json

The bundle and restore destinations must not already exist. The tool creates a sibling staging directory, verifies copied bytes, and reserves the final destination with exclusive directory creation. It never intentionally replaces an existing destination. If publication is interrupted after destination reservation, partial output is retained for operator inspection; do not delete it until evidence is captured.

## Manifest and integrity

The manifest uses canonical UTF-8 JSON (sorted keys, compact separators, no NaN) and SHA-256. Each included file has a normalized relative POSIX path, byte length, and content digest. Entries are sorted; totals are derived. The manifest digest covers schema, exclusion policy, entries, and totals. Rebuilding from the same file bytes and paths produces the same digest.

Verification checks schema, manifest digest, totals, path safety, duplicate/case-fold collisions, symlinks, missing files, changed bytes, and unexpected files. Verification is observational: it does not repair the bundle.

## Exclusions and privacy

The initial default policy excludes .git, common caches, node_modules, .env*, names containing credentials or secret, and common private-key/container extensions (.pem, .key, .p12, .pfx). This is a conservative filename policy, not a secret scanner and not a guarantee that sensitive data is absent. Review the source and resulting manifest before storing a bundle. No cloud upload or telemetry is implemented.

## Restore safety

Restore first verifies the independent bundle, copies only listed files into a fresh sibling staging directory, re-inventories and verifies the staged bytes, then reserves and publishes to a previously absent destination. Existing destinations are refused. The source bundle is not modified.

## Worker lease registry capture

The LocalOrchestrator worker lease registry stores its append-only event log at the configured eventLogPath and task payload files in the sibling directory named eventLogPath + ".payloads". Both are required for a useful recovery point; backing up only the JSONL journal is incomplete. The registry lock is eventLogPath + ".lock".

For a consistent filesystem-level capture, stop registry writers and workers first, wait for the lock to be released, then capture the event log and payload directory together under one source directory. Do not copy an active journal or payload directory and call it a consistent snapshot. Restore both to a clean location and point a separately configured registry instance at the restored journal path. Run the registry's observational verify() before any state-changing operation. Do not use snapshot() as a verification substitute: the current snapshot path runs lease expiry/reconciliation and can append events. Keep the original recovery bundle immutable; conduct any claim/replay exercise on a second disposable copy.

Task payloads may contain user-provided task content. The filename exclusion rules do not inspect payload contents. Treat the resulting bundle as sensitive local data, apply appropriate filesystem access controls, and do not upload it without separate explicit authorization. The generic bundle tool does not currently coordinate with the registry lock or verify registry semantics itself.

## Clean-room drill procedure

1. Create a disposable fixture containing text, nested paths, and binary bytes.
2. Create the bundle in a separate directory and record the manifest digest and file/byte totals.
3. Verify the bundle.
4. Make the original fixture unavailable (for a test fixture, remove it inside the temporary test harness only).
5. Restore from the independent bundle into a previously absent destination.
6. Verify file contents and hashes, record duration and environment, then retain the test output.
7. Repeat after deliberate bundle tampering and confirm verification fails without altering the bundle.

The recovery_drill.py command emits bounded JSON evidence with environment, synthetic fixture scope, manifest digest, restored counts, elapsed time, and tamper-rejection outcome. The GitHub Actions workflow retains this report as a short-lived artifact when the job reaches the drill step. This automated drill uses a disposable synthetic fixture; it is not proof of a full repository backup, external/offline media custody, Windows ACL fidelity, empty-directory preservation, service restart recovery, or a real operator-led disaster drill.

## Known limitations / production gates

- No signatures, signing-key custody, encryption-at-rest, retention policy, media rotation, or independent storage provider.
- No preservation of ACLs, ownership, timestamps, extended attributes, hard links, sparse-file metadata, or empty directories.
- Filename exclusions are not a content-aware secret scanner; inspect source and manifests.
- No explicit approval workflow, backup scheduling, incremental/deduplicated storage, or RPO/RTO measurement.
- The generic tool does not acquire the worker-registry lock; active-registry capture requires operator quiescence.
- Filesystem races and platform-specific reparse-point behavior require deeper Windows/Linux testing and review.
- A matching SHA-256 manifest establishes byte consistency with that manifest, not trusted origin or semantic correctness.

Do not label this implementation enterprise production-ready until cross-platform CI, secret-scanning review, independent storage verification, restore interruption tests, operator drill evidence, registry-level restore tests, and independent security review are complete.
