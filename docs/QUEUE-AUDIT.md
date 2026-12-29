# Actions queue audit

- Repository: `HeavenzFire/HeavenzFire`
- Branch: `hardbake/local-orchestrator-dots`
- Audited: 2026-12-29 (UTC; GitHub Actions API snapshot)
- Scope: newest 1,000 workflow-run records returned from a 1,909-run branch history. This is a bounded snapshot, not a claim about all 1,909 records.
- Observed active states: **659 total** = **656 queued + 3 pending**; **0 in_progress** in this sample.

## Active counts by workflow

| Workflow | Queued | Pending | Total |
|---|---:|---:|---:|
| Production freeze manifest and guard | 162 | 0 | 162 |
| Dots hardbake validation | 94 | 0 | 94 |
| Unified Field Local Orchestrator | 83 | 0 | 83 |
| UF-TCP and Local Orchestrator | 82 | 0 | 82 |
| Cross-slice parity and dry-run compactor | 75 | 0 | 75 |
| Swarm advance regression | 68 | 0 | 68 |
| Release evidence gate | 14 | 0 | 14 |
| HeavenzFire Dots tests | 9 | 0 | 9 |
| immutable-audit-ledger | 6 | 0 | 6 |
| Post-merge canary rollback guard | 1 | 1 | 2 |
| Production Proof Envelope | 2 | 0 | 2 |
| Cold Bundle Seal | 2 | 0 | 2 |
| Green receipt verifier | 2 | 0 | 2 |
| Swarm observability | 2 | 0 | 2 |
| Launch 10k Logical Dots | 1 | 0 | 1 |
| Dots bounded autonomous service arms | 0 | 1 | 1 |
| Dots named-brain sample proof | 1 | 0 | 1 |
| Signed release receipt | 1 | 0 | 1 |
| Deployment permit consumption ledger | 1 | 0 | 1 |
| Signed deployment permit | 1 | 0 | 1 |
| Release root closure | 1 | 0 | 1 |
| Signed release set | 1 | 0 | 1 |
| Provenance trust policy | 1 | 0 | 1 |
| Build provenance attestation | 1 | 0 | 1 |
| Signer separation attestation | 1 | 0 | 1 |
| Revocation-aware release chain | 1 | 0 | 1 |
| Emergency root control | 1 | 0 | 1 |
| External root rotation guard | 1 | 0 | 1 |
| Custody ledger | 1 | 0 | 1 |
| Final air-gap seal | 1 | 0 | 1 |
| Release bundle proof | 1 | 0 | 1 |
| Release handoff attestation | 1 | 0 | 1 |
| Airgap handoff receipt | 1 | 0 | 1 |
| Manifest seal anchor | 1 | 0 | 1 |
| Audit manifest seal | 1 | 0 | 1 |
| Audit parity receipt | 1 | 0 | 1 |
| Handoff Audit Index | 1 | 0 | 1 |
| Handoff Manifest Seal | 1 | 0 | 1 |
| Bundle Manifest Chain | 1 | 0 | 1 |
| Archive Parity Attestor | 1 | 0 | 1 |
| Ledger Checkpoint Anchor | 1 | 0 | 1 |
| Retention Ledger Chain | 1 | 0 | 1 |
| Retention Sweep Digest | 1 | 0 | 1 |
| Retention Heartbeat Monitor | 1 | 0 | 1 |
| Archive Closure & Final Proof | 1 | 0 | 1 |
| Capability Parity Registry | 1 | 0 | 1 |
| Master Release Index | 1 | 0 | 1 |
| Tombstone Retention Policy | 1 | 0 | 1 |
| Archive Recall Verifier | 1 | 0 | 1 |
| Ledger Cold-Storage Compactor | 1 | 0 | 1 |
| Post-Cutover Audit Trail | 1 | 0 | 1 |
| Cutover Completion Certificate | 1 | 0 | 1 |
| Live Readiness Probe | 1 | 0 | 1 |
| Incident dispatch | 1 | 0 | 1 |
| Post-deploy drift sentinel | 1 | 0 | 1 |
| Swarm epilogue | 1 | 0 | 1 |
| Operator handoff manifest | 1 | 0 | 1 |
| Production promotion and rollback coordinator | 1 | 0 | 1 |
| Cold-start bootstrap attestor | 1 | 0 | 1 |
| Release pack deterministic archiver | 1 | 0 | 1 |
| Swarm production cutover index | 1 | 0 | 1 |
| Swarm observability drift detector | 1 | 0 | 1 |
| Deterministic merge quorum | 1 | 0 | 1 |
| Distributed CI correlator | 1 | 0 | 1 |
| Swarm checkpoint integrity | 1 | 0 | 1 |
| Native Core Branch CI | 0 | 1 | 1 |
| cold-start-cutover-burnin | 1 | 0 | 1 |
| deterministic-replay-quarantine | 1 | 0 | 1 |
| schema-migration-compatibility | 1 | 0 | 1 |
| Sophia Room G3 Acceptance | 1 | 0 | 1 |

## Superseded-run disposition

The large historical queues are dominated by repeated push-triggered workflow runs against older commit SHAs. Treat old queued/pending runs from superseded branch commits as cancellation candidates **only after checking the workflow's purpose and whether it is the latest required proof**.

High-volume candidate families in this snapshot:
- Production freeze manifest and guard (162 queued)
- Dots hardbake validation (94 queued)
- Unified Field Local Orchestrator (83 queued)
- UF-TCP and Local Orchestrator (82 queued)
- Cross-slice parity and dry-run compactor (75 queued)
- Swarm advance regression (68 queued)

**Protected — do not cancel:** `Launch 10k Logical Dots` and the cloud cascade workflow. Keep the newest launch run and all required launch/cascade evidence. The current launch run at audit time was [#52527517835](https://github.com/HeavenzFire/HeavenzFire/actions/runs/52527517835), queued on merge SHA `4e38131166666c4699fbf701e2b31ee4fa8449bf`.

This audit records candidates; it does not claim cancellation. The connected GitHub action surface available during this run exposed workflow-run reads but no cancel-workflow-run operation, so no queued or pending run was cancelled. Do not infer a successful cancellation from this document.

## 10k execution status at audit time

Run [#52527517835](https://github.com/HeavenzFire/HeavenzFire/actions/runs/52527517835) remained queued; its `launch-10k` job had not started. Consequently, this audit did not produce a new 10,000-Dot execution, receipt, signature, or workload count. Prior local in-memory results are separate and are not re-labelled as hosted execution.

## Follow-up

1. Use a GitHub Actions-capable operator session to cancel only superseded non-protected runs after verifying their workflow IDs and commit SHAs.
2. Preserve the newest launch and cascade runs; re-check the launch job after queue cleanup.
3. Re-run the audit with pagination beyond the newest 1,000 records if a complete historical queue inventory is required.
