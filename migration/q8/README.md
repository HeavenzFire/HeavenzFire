# Q8 — Desktop / IoT Hub Migration Load

Status: implementation contract and deterministic unit-test harness. No live desktop, hub, device, quota provider, identity store, or memory store was contacted by this change.

## Scope and invariants
- Zach-owned desktop/hub/devices/origins only; operator confirms ownership before inventory or device operations.
- Never bypass, reset, rotate around, or evade provider quotas. A saturated quota pauses admission and preserves queued work.
- No credentials, private keys, recovery codes, raw identity exports, or personal memory payloads in Git, logs, CI artifacts, or evidence packets.
- Default-deny egress. Allowlist only owner-approved local endpoints and explicitly approved update/model sources; record each exception.
- No production cutover, OTA, pairing, device commissioning, service restart, or destructive cleanup without Zach's explicit approval.
- GPT worker authors branch artifacts; Muse independently verifies; Zach approves. This branch is not a merge authorization.

## Install / load sequence
1. **Freeze and inventory** — capture OS/build, CPU, RAM, GPU/VRAM/driver, disk free/total, power/thermal state, installed runtimes, model inventory, listening ports, hub firmware, device inventory and ownership attestations. Redact serials and identifiers in shared evidence.
2. **Capacity gate** — measure current and peak CPU/RAM/VRAM/disk/network; reserve headroom for the existing desktop session and rollback snapshot. If metrics are unknown, stop before install.
3. **Stage** — verify signed installers and hashes; install into a versioned side-by-side directory; do not replace the active runtime. Pin versions and record provenance.
4. **Identity** — export only through the local owner-controlled identity store's documented encrypted-envelope mechanism. Keep private keys non-exportable where supported; otherwise use Zach-controlled encrypted removable storage and never expose key bytes to this worker. Verify envelope signature, recipient, version, and restore procedure.
5. **Memory** — export a versioned manifest and encrypted payload locally. Preserve source IDs, timestamps, provenance, consent/retention flags, and tombstones. Hash before/after; dry-run import into an isolated target namespace; reject schema downgrade, duplicate IDs with conflicting content, and unverified provenance.
6. **Load shaping** — begin with one noncritical workload and one owned test device. Use bounded batches, max-inflight controls, persisted checkpoints, exponential backoff only within documented provider retry guidance, and a hard stop at quota exhaustion. Do not increase concurrency automatically.
7. **Validation** — verify health, identity continuity, memory counts/hash, event ordering, local-only egress, offline store-and-forward, restart recovery, and device ownership. Compare resource peaks against measured preflight headroom.
8. **Cutover** — require Zach approval, Muse verification, a tested rollback snapshot, and an agreed maintenance window. Switch traffic only after all gates pass.
9. **Rollback** — stop new admission, drain or persist in-flight work, restore the prior runtime pointer/config, replay from the last verified checkpoint, and verify health. Keep the new version quarantined for diagnosis. Never delete the previous runtime during the observation window.

## Quota saturation behavior
- Treat provider 429 / quota-exhausted responses and local budget exhaustion as **PAUSE**, not as a reason to switch accounts, credentials, endpoints, regions, or identities.
- Persist queue and checkpoint locally; apply a single bounded retry schedule only when provider documentation explicitly permits it.
- Keep a per-provider request budget below the documented ceiling with an owner-configured safety margin. Unknown ceiling = zero external requests.
- Local Ollama inference can reduce reliance on hosted inference quotas, but does not remove hardware, model-license, download-bandwidth, disk, or optional API constraints.

## Exact blockers — last recorded, not live-verified
| Area | Known state | Blocking evidence/action |
|---|---|---|
| Desktop | Windows 11 Home; build and hardware dimensions unknown | Capture OS build, CPU, RAM, GPU/VRAM/driver, disk free space, thermal/power state |
| Runtime | Ollama path previously recorded at C:/Users/rucke/AppData/Local/Programs/Ollama/ollama.exe; installed version/models not freshly verified | ollama --version, ollama list, service health and model storage footprint |
| Local services | UnifiedField 127.0.0.1:8765, PeerLink :18990, Orchestrator :18797, Ollama :11434 previously recorded; current listeners/health unverified | Local-only port and health checks; no external scanning |
| Storage | Prior free-space observations varied around 73–75 GB; current free space unknown | Re-measure volumes and reserve backup/model capacity before downloads |
| IoT hub | Exact hub model, firmware, radio adapters, owned-device list, current load, and quota figures not supplied | Owner-only local inventory; record firmware, capacity, device ownership, provider quota ceiling/current usage |
| Identity | No reviewed current export or restore evidence | Zach-controlled encrypted envelope and restore drill; no key sharing |
| Memory | No reviewed current manifest/import report | Versioned export, schema compatibility, hash/count reconciliation, isolated dry run |
| Operations | Browser extension, live inference, full egress audit, and rollback drill remain unverified in prior status | Separate measured tests; no claim of deployment until run on ZDH |

Previously recorded local model names were qwen2.5:3b and gemma3:1b; treat them as historical inventory hints, not confirmed installed models.

## Acceptance tests
The test_q8_migration.py suite covers: bounded quota admission; concurrency saturation; quota-window pause and recovery; invalid quota configuration; bounded batch math; byte-integrity digest; ordered phase progression; required evidence gates; terminal rollback; and rollback target validation.

Additional on-machine acceptance evidence is required for:
- real hardware inventory and resource peak measurements;
- actual hub/device ownership and firmware inventory;
- live local endpoint health and Ollama inference;
- identity restore from the Zach-controlled encrypted envelope;
- memory export/import round-trip with source-to-target reconciliation;
- host-wide egress default-deny audit;
- offline queue/replay and restart recovery;
- rollback drill restoring the previous runtime.

## Evidence naming
Use UTC timestamped, redacted artifacts under evidence/q8/:
- Q8-YYYYMMDDTHHMMSSZ-desktop-inventory.json
- Q8-YYYYMMDDTHHMMSSZ-hub-device-inventory.json
- Q8-YYYYMMDDTHHMMSSZ-resource-baseline.json
- Q8-YYYYMMDDTHHMMSSZ-quota-budget.json
- Q8-YYYYMMDDTHHMMSSZ-identity-envelope-verification.json
- Q8-YYYYMMDDTHHMMSSZ-memory-manifest-verification.json
- Q8-YYYYMMDDTHHMMSSZ-offline-replay.json
- Q8-YYYYMMDDTHHMMSSZ-egress-audit.json
- Q8-YYYYMMDDTHHMMSSZ-rollback-drill.json
- Q8-YYYYMMDDTHHMMSSZ-test-results.txt
- Q8-YYYYMMDDTHHMMSSZ-SHA256SUMS.txt

Evidence must state SIMULATED, LOCAL_MEASURED, or DEVICE_MEASURED; include command, exit code, environment/version, timestamp, and redaction note. Never include secrets or raw personal memory.

## Stop conditions
Unknown hardware capacity; insufficient rollback storage; identity or memory integrity mismatch; unverified device ownership; unexpected outbound traffic; quota exhausted; repeated 429s; thermal throttling; disk pressure; failed offline replay; or missing approvals. On any stop condition, preserve checkpoints and remain on the previous runtime.
