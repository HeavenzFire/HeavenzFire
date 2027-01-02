# HeavenzFire MCP logoff/reboot recovery proof plan

**Status:** Plan only. No logoff, reboot, task registration, task start/stop, task deletion, or task modification was performed during this audit.

**Repository:** `HeavenzFire/HeavenzFire`
**Branch:** `feat/heavenzfire-forge-platform-20261227`
**Baseline HEAD:** `ca7e76ed2eda96a0e6e2ec08992425c2348354a3`

## 1. Preconditions and stop conditions

Do not run the live logoff/reboot proof until the duplicate scheduled-task configuration is reconciled by the owner.

Current read-only task audit found:
- Two enabled tasks with the exact same legacy MCP watchdog action: `HeavenzFire-MCP-Watchdog` and `HeavenzFire-MCP-Watchdog-Redundant` (one Running, one Ready).
- A separate `HeavenzFire-MCP-Permanent` logon task whose action includes `-EnableShell -ExposeTunnel` and whose principal is Highest (currently Ready; last result `1`).
- A separate `HeavenzFire-Watchdog` task running the repository-level watchdog.
- Current read-only count: 223 total registered tasks; 7 relevant MCP/PeerLink/watchdog tasks, all enabled; 4 of the 7 running; 1 exact duplicate action group of 2 tasks.
- Other legacy MCP/PeerLink startup tasks.

Do not infer that multiple scheduled tasks provide independent redundancy. Confirm the intended single owner for each listener before testing. No tasks are to be deleted as part of this plan.

Stop if any of the following is true:
- More than one process owns a protected listener.
- A task action unexpectedly enables shell or a tunnel.
- The owner credential fingerprint changes.
- The integrity chain or anchor fails verification, sequence decreases, or a quarantine file appears unexpectedly.
- A restart path proposes automatic rebaseline without explicit owner authorization.
- Any unrecognized process is listening on an expected service port.

## 2. Baseline capture (before logoff)

Capture one timestamped evidence bundle:
1. `git branch --show-current` and `git rev-parse HEAD`.
2. MCP `/health` status and credential fingerprint (never the bearer token).
3. PeerLink and Orchestrator health on loopback.
4. Integrity verification result, sequence, and head hash.
5. SHA-256 hashes and metadata for the active chain and anchor files; do not copy or expose key material.
6. For every related scheduled task: task path/name, enabled/state, trigger type and boundary, action, principal/run level, multiple-instance policy, restart count/interval, last run time, and last result.
7. Listener PID and process command line for each protected port.

Record optional services as optional; do not treat an unconfigured Dots or Browser service as a failure.

## 3. Logoff/relogin proof

After the task audit is reconciled and an owner-approved maintenance window is available:

1. Save all work and record the baseline bundle.
2. Perform a normal Windows sign-out; do not terminate services manually.
3. Sign in to the same Windows account.
4. Wait for the approved logon trigger and bounded startup window.
5. Verify exactly one expected listener per configured service:
   - MCP: `127.0.0.1:18888`
   - PeerLink: `127.0.0.1:18990`
   - Orchestrator: `127.0.0.1:18797`
   - Browser Platform: `127.0.0.1:18889`, only if configured
   - Dots: `127.0.0.1:18799`, only if configured
6. Verify the task state, trigger, action, run identity, last-run time, and last result.
7. Re-run integrity verification. The sequence must be nondecreasing, the chain must authenticate, and the original anchor must not be silently replaced.
8. Compare credential fingerprint and process ownership with the baseline.
9. Preserve all logs and any quarantine artifacts. Do not delete or rebaseline them.

**Pass:** one approved owner per configured listener, all configured health checks pass, credential fingerprint is unchanged, integrity verifies, and no unexpected quarantine/rebaseline occurred.

## 4. Reboot proof

Only after logoff/relogin proof passes and the owner approves a separate maintenance window:

1. Capture a fresh baseline bundle and flush application writes normally.
2. Reboot normally; do not invoke repair/rebaseline switches as part of the reboot test.
3. After sign-in, repeat the listener, task, credential, and integrity checks from section 3.
4. Confirm the chain continues from the prior authenticated head; a fresh chain or anchor is not an acceptable silent recovery.
5. Verify no duplicate watchdog or MCP process was created and no unapproved tunnel was opened.
6. Capture task and service logs, timestamps, PIDs, hashes, sequence, and head hash.

**Pass:** same criteria as logoff/relogin, with continuity from the pre-reboot authenticated head.

## 5. Failure handling

- Preserve chain, anchor, logs, and quarantine files. Never delete them to make a health check pass.
- Do not automatically rebaseline a failed chain.
- Do not adopt or terminate an unowned listener.
- Stop the proof and report the exact failing task, port, PID, result code, and integrity evidence.
- Any recovery requiring owner credentials must be an explicit, separately approved operation.

## 6. Current evidence versus pending proof

- Automated unit/integration evidence: 112/112 PeerLink tests passed locally across 9 test files (56.8 seconds); 0 failed, 0 cancelled, 0 skipped. The new six-process stale-lock reclamation race test and six-process append-sequence test passed. Watchdog six-instance contention uses an explicit six-worker arrival barrier. Coverage includes quarantine recovery, startup-only recovery, watchdog single-instance contention, and six simultaneous MCP connections.
- PowerShell syntax: `HeavenzFire-MCP-Watchdog.ps1` and `Start-HeavenzFire-MCP.ps1` parsed successfully, 2/2.
- Recovery hardening now invokes the adjacent launcher from `$PSScriptRoot` without shell/recovery/rebaseline flags; explicit MCP restart refuses to stop a listener while either known watchdog task or watchdog process is active.
- Integrity stale-lock reclamation is serialized by a reaper directory; malformed, missing, or unreadable owner metadata is treated as inconclusive and preserved fail-closed.
- Remaining verified engineering item: `appendLocked()` still calls full-chain `verifyInner()` on each append. A bounded authenticated-segment/checkpoint design is required before changing that behavior; no unsafe cache shortcut was introduced. A crash leaving the `.reaper` guard may require explicit owner inspection and manual recovery; reclamation fails closed rather than stealing it.
- Live integrity verification at latest capture: sequence 3883, head `c4e316c69c0266bd25d1b3daeba54323fe195bfd4ac94af925c8a222f632023f`.
- Scheduled task audit: read-only; duplicate action group and shell/tunnel startup configuration found.
- **Not performed:** Windows logoff, reboot, post-reboot health verification, or real-world recovery proof.
