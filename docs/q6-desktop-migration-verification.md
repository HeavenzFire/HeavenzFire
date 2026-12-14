# Q6 Desktop Migration Verification & Collaborator Load

## Scope and invariants
- Repository work is isolated to `feat/q6-desktop-migration-verification-20261214`; do not merge or modify `main`.
- Test only the Zach-owned Windows desktop and explicitly authorized loopback services.
- No Muse/Meta quota bypass, account/server probing, credential collection, or third-party monitoring.
- No outreach or invitations. Zach must approve exact recipients and access scope separately.
- No telemetry: reports are written locally by default; publish only after Zach's explicit approval.
- This harness is a verifier, not an installer, service controller, firewall editor, or credential manager.

## Known local topology (operator-confirm before testing)
| Component | Expected address | Purpose |
|---|---|---|
| UnifiedField | `127.0.0.1:8765` | Local UI/API; verifier default health route `/health` must be confirmed |
| Orchestrator | `127.0.0.1:18797` | Task coordination |
| PeerLink | `127.0.0.1:18990` | Local peer bridge |
| Ollama | `127.0.0.1:11434` | Local inference API |
| llama.cpp | Previously observed route; port/health path must be confirmed | Alternate local inference |

Historical notes are not current measurements. Prior supplied desktop logs identified Windows 11 Home, Ollama at `127.0.0.1:11434`, and local models `qwen2.5:3b` and `gemma3:1b`; treat these as historical leads, not verified current inventory. Verify process ownership, ports, model availability, and health routes on the desktop before treating this table as live state.

## Verification commands
Run from repository root with Python 3.10+:

```powershell
python -m unittest discover -s tests -v
python scripts/q6_migration_verify.py --offline --workers 3
python scripts/q6_migration_verify.py --workers 3
```

The default verifier probes only loopback. Online mode means the desktop is in its normal online state while local services are probed; it does not call external providers. Use `--workers 0` for serial health checks, then increase gradually (1, 2, 3, 6) while watching Task Manager and service logs. Do not jump to 72 workers without a measured resource budget.

The script writes `q6-migration-report.json` in the current directory. Keep reports local unless Zach authorizes publication. A passing report is health-check evidence only, not proof of inference correctness, throughput, complete egress isolation, or absence of hidden dependencies.

## Migration acceptance gates
1. **Inventory:** record Windows edition/build, CPU, GPU, VRAM, RAM, free disk, admin/install rights, Python version, Ollama version, model IDs and hashes. Do not record secrets.
2. **Backup:** verify a restorable backup of user data/configuration; exclude credential stores and private keys from evidence.
3. **Offline boot:** disconnect internet using the machine owner's normal controls; start local services; verify UI, orchestrator, PeerLink and local inference. No hosted credentials may be required.
4. **Inference:** execute a harmless fixed prompt against a locally stored model; record model ID, response, latency, exit status and resource use.
5. **Online boot:** restore connectivity normally; repeat local checks; verify local requests still route to local inference and do not silently fall back to hosted providers.
6. **Restart/recovery:** reboot; confirm services recover according to documented startup policy; verify queued work is either replayed safely or visibly rejected.
7. **Isolation:** inspect owner-controlled firewall/process configuration manually. The Python harness does not prove zero outbound traffic.
8. **Load:** ramp 1 → 2 → 3 → 6 workers; record throughput, p50/p95 latency, error rate, queue depth, RAM/VRAM and thermal throttling. Stop on instability or resource exhaustion.
9. **Rollback:** demonstrate restoration from backup and return to the prior known-good runtime.
10. **Sign-off:** Zach reviews evidence; GPT prepares changes; Muse independently verifies; Zach alone approves any merge. This branch remains unmerged.

## Collaborator onboarding load sequence
1. Zach defines each collaborator's identity, purpose, data boundary and expiration date.
2. Zach approves exact invitee(s) and exact repository/device permissions. No invitations are sent by this workflow.
3. Start read-only: architecture map, safety boundaries, runbook and synthetic fixtures only.
4. Grant a dedicated feature branch; prohibit direct pushes to `main`, secrets access and production data by default.
5. Require local setup and unit tests before access to integration fixtures.
6. Use synthetic data and least-privilege service accounts; never share personal tokens or private keys.
7. Require a named reviewer, reproducible test output and evidence manifest for every change.
8. Zach reviews access logs and revokes access at task completion or expiration.

## Exact desktop blockers — unresolved until measured
- [ ] Physical desktop session/access and owner authorization for diagnostics.
- [x] Windows edition historically identified as Windows 11 Home; exact current build and administrator rights remain unverified.
- [ ] CPU model/core count and virtualization availability.
- [ ] GPU model, driver, dedicated/shared VRAM and supported acceleration backend.
- [ ] Installed RAM and available RAM under idle and load.
- [ ] Disk capacity/free space for models, caches, logs and rollback image.
- [ ] Stable network access and model-download bandwidth for initial provisioning.
- [ ] Python/runtime versions and package installation rights.
- [ ] Ollama and llama.cpp process/version/model inventory; historical Ollama models were `qwen2.5:3b` and `gemma3:1b`, but current model files, versions and checksums remain unverified.
- [ ] Actual bound ports and health routes for UnifiedField, Orchestrator, PeerLink, Ollama and llama.cpp.
- [ ] Service startup/restart mechanism and local account permissions.
- [ ] Local firewall rules and outbound-egress policy, reviewed by Zach.
- [ ] Backup destination, encryption and tested restore procedure.
- [ ] Available worker budget derived from measured RAM/VRAM/CPU, not an assumed 72-worker target.
- [ ] Collaborator identities, exact permissions, expiration and Zach's explicit invite approval.

## Evidence naming
Store sanitized, non-secret evidence under `evidence/q6/`:
- `Q6-<UTC>-desktop-inventory.md`
- `Q6-<UTC>-offline-report.json`
- `Q6-<UTC>-online-report.json`
- `Q6-<UTC>-load-ramp.csv`
- `Q6-<UTC>-rollback-check.md`
- `Q6-<UTC>-signoff.md`

Every evidence record must include repository, branch, commit SHA, machine-local timestamp with timezone, command, exit code, and operator. Redact usernames, IPs beyond loopback, tokens, keys, and personal data.

## Current evidence status
- Branch creation and committed files are recorded in GitHub history.
- No desktop was accessed and no local runtime tests were executed by this change.
- No offline/online PASS is claimed.
- No collaborators were contacted or invited.
- No merge or main-branch write was performed.
