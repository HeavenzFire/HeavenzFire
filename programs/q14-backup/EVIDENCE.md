# Q14 Evidence Packet — Encrypted Backup / Disaster Recovery

**Repository:** `HeavenzFire/HeavenzFire`  
**Branch:** `worker/q14-encrypted-backup-disaster-recovery`  
**Current implementation commit:** `d12a1c348df593b8a6bc8bf7a2ddfa35d56e72a7`  
**Base:** `main` at `66180596f89f7fa2cdbfd37a0504a210920c09c4`  
**Status:** Prototype implemented; automated synthetic-data tests pass; Muse review and Zach approval pending. No merge to main.

## Delivered artifacts

| Path | Purpose |
|---|---|
| `programs/q14-backup/pyproject.toml` | Python package and dependencies |
| `programs/q14-backup/src/q14_backup/core.py` | Authenticated backup, manifest verification, safe staged restore |
| `programs/q14-backup/src/q14_backup/cli.py` | Local CLI using process-environment secret injection |
| `programs/q14-backup/tests/test_core.py` | Synthetic round-trip and adversarial tests |
| `programs/q14-backup/DRILL-RUNBOOK.md` | Desktop and IoT-hub drill procedure and limitations |
| `.github/workflows/q14-backup-tests.yml` | Python 3.11–3.13 CI matrix |

## Implementation facts

- Encryption: AES-256-GCM authenticated encryption from the maintained `cryptography` package.
- Key derivation: scrypt, random 16-byte salt, 12-byte nonce; key is derived from operator-supplied passphrase and is not persisted.
- Integrity: authenticated ciphertext plus per-file SHA-256 and byte-count manifest checks.
- Restore: validates the complete archive before writing; writes into a sibling staging directory; refuses an already-existing destination.
- Input safety: rejects source symlinks and non-regular files; rejects archive traversal, duplicate paths, non-regular members, malformed manifests, wrong keys, and modified ciphertext.
- Scope: local-only, no network calls or telemetry. No real desktop or IoT device has been accessed.

## Measured CI evidence

Workflow: **Q14 backup tests**, run **#2**, ID `49405123639`  
Commit tested: `d12a1c348df593b8a6bc8bf7a2ddfa35d56e72a7`  
Final conclusion: **success**.

| Python | Result |
|---|---|
| 3.11 | 9 passed in 0.34s |
| 3.12 | 9 passed |
| 3.13 | 9 passed |

**Aggregate:** 27 test executions passed across three Python versions. The 3.11 job log directly records `9 passed in 0.34s`; all three job conclusions are success.

### Failure-and-correction record

Workflow run #1 (`49405019856`) failed because the test fixture helper attempted to create a nested directory before creating its parent. This was a test setup defect, not a product test failure. Commit `d12a1c348df593b8a6bc8bf7a2ddfa35d56e72a7` creates the fixture root first. Workflow run #2 then passed on all three Python versions. The runner emitted an existing repository submodule cleanup warning for `planetary-mesh-global` after the test steps; the Q14 workflow conclusion remained success.

## What has not been demonstrated

- No physical desktop or IoT hub restore drill has been run.
- No power-loss, real disk-full, ransomware, or device-loss simulation has been run.
- No recovery-point objective (RPO) or recovery-time objective (RTO) has been measured.
- No independent cryptographic/security review has been completed.
- No key escrow, key rotation, secure deletion, incremental/deduplicated backup, scheduler, or multi-volume recovery is implemented.
- Prototype reads archive contents into memory and is not yet validated for large datasets.
- A same-device backup is not disaster protection; a separately stored offline copy and custody process are required.

## Review gates

- [x] Isolated branch created; no main writes.
- [x] Implementation and runbook committed.
- [x] Synthetic adversarial tests executed in CI.
- [x] CI passed on Python 3.11, 3.12, and 3.13.
- [ ] Muse independent verification.
- [ ] Zach review and approval.
- [ ] Desktop drill on Zach-owned hardware.
- [ ] IoT hub drill on Zach-owned hardware.
- [ ] Threat model, key recovery, retention, and operating procedures approved.

**Disposition:** HOLD for Muse verification and Zach approval. No production-readiness, hardware-recovery, or disaster-resilience certification is claimed.
