# HeavenzFire MCP logoff/reboot recovery proof plan

**Status:** Plan only. No logoff, reboot, task registration, task start/stop, task deletion, or task modification was performed during this audit.

**Repository:** `HeavenzFire/HeavenzFire`
**Branch:** `feat/heavenzfire-forge-platform-20261227`
**Baseline HEAD:** `1098dd1171118dff2f36e1cc57b67707b45e88ae`

## 1. Preconditions and stop conditions

Do not run the live logoff/reboot proof until the duplicate scheduled-task configuration is reconciled by the owner.

Current read-only task audit found:
- Two enabled tasks with the exact same legacy MCP watchdog action: `HeavenzFire-MCP-Watchdog` and `HeavenzFire-MCP-Watchdog-Redundant`.
- A separate `HeavenzFire-MCP-Permanent` logon task whose action includes `-EnableShell -ExposeTunnel` and whose principal is Highest.
- A separate `HeavenzFire-Watchdog` task running the repository-level watchdog.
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

- Automated unit/integration evidence: 109/109 PeerLink tests passed locally in two bounded runs (34 MCP tests + 75 remaining PeerLink tests). The six-process append-race test also passed three consecutive isolated stress runs. Coverage includes quarantine recovery, startup-only recovery, watchdog single-instance contention, and six simultaneous MCP connections.
- Live runtime integrity: verified at sequence 1366, head `4f9db19de71020395db39e4da3fa4435490f294bf37eee1787af146ae741256f` at audit time.
- Scheduled task audit: read-only; duplicate action group and shell/tunnel startup configuration found.
- **Not performed:** Windows logoff, reboot, post-reboot health verification, or real-world recovery proof.
