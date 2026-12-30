# LocalStack launcher engineering record — 2026-12-30

## Branch and preservation
- Repository: `HeavenzFire/HeavenzFire`.
- Branch: `hardbake/local-orchestrator-dots`.
- Base HEAD before launcher work: `79353ee9549c3f69eb9437693eac48ff7ed0e532`.
- Branch tracking state before work: 1 ahead / 307 behind `origin/hardbake/local-orchestrator-dots`.
- Target worktree was clean before changes. Separate `fix/e2e-local-only-20261228` worktree had 28 tracked staged/unstaged modifications and was not touched.
- No reset, stash, clean, checkout, merge, push, or service termination.

## Launcher implementation
Added:
- `UnifiedField/Start-HeavenzFire-LocalStack.ps1`
- `UnifiedField/Start-HeavenzFire-LocalStack.Tests.ps1`

Behavior:
- Checks loopback health identity for MCP 18888, orchestrator 18797, PeerLink 18990.
- Verifies the actual loopback listener and owning PID.
- Starts MCP only through existing local MCP launcher, with no shell/tunnel flags.
- Starts orchestrator + PeerLink only through existing local bridge launcher when both are absent; that launcher enforces its local Ollama/model preflight and DPAPI token handling.
- Fails closed if a port is occupied by an unverified service or only one of orchestrator/PeerLink is available. Never stops or replaces a running process.
- RAM gate defaults to 1024 MB free before starting a child launcher.
- A local exclusive file lock serializes concurrent scheduled-task invocations.
- `-VerifyOnly` performs health/listener checks and never starts services.
- `-InstallScheduledTask` repoints the existing `HeavenzFire-MCP-Permanent` and `HeavenzFirePeerLinkSupervisor` task actions to this launcher while preserving their existing triggers/principals/settings. The legacy MCP action that included `-EnableShell -ExposeTunnel` is removed from the task action; the launcher uses no public tunnel and does not enable shell.

## Measured local evidence
- Initial free RAM: 964,702,208 bytes (~920 MB) from system-info; subsequent PowerShell samples varied from 528 MB to 1,016 MB and then 815 MB. RAM remained volatile and below the 1024 MB start gate for much of the session.
- Existing service listeners observed: MCP PID 14736 on 127.0.0.1:18888; orchestrator PID 31192 on 127.0.0.1:18797; PeerLink PID 18204 on 127.0.0.1:18990.
- Health identities: `heavenzfire-mcp`, `heavenzfire-local-16-agent-orchestrator`, `heavenzfire-peerlink-hub`.
- `-VerifyOnly` completed with exit code 0; all three services passed health and loopback-listener checks; `STARTED=0`; RAM before/after 758/766 MB for that run.
- Task action update completed for `HeavenzFire-MCP-Permanent` and `HeavenzFirePeerLinkSupervisor`. Both actions now point to `UnifiedField/Start-HeavenzFire-LocalStack.ps1` without shell or tunnel arguments.
- A manual `Start-ScheduledTask` was issued for `HeavenzFire-MCP-Permanent`; the later terminal task result was `0` (success). All three original service PIDs/ports remained unchanged. This is an idempotent launcher-task exercise, not a reboot test.\n- `HeavenzFirePeerLinkSupervisor` action now points to the unified launcher, but its pre-existing invocation was still `Running` with stale prior LastTaskResult `2147946720` at final capture. It was not stopped or restarted; its next logon invocation will use the new action.
- Process-name check found zero `blender` or `Talk` matches. No processes were killed or restarted.

## Tests and failures
- `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File UnifiedField/Start-HeavenzFire-LocalStack.Tests.ps1`: final result **13 passed, 0 failed**. The tests cover parser validity, required ports, loopback URLs, RAM gate, health identity, fail-closed partial state, no process termination, no public tunnel, no shell enablement, task action repair, concurrency lock, verify-only behavior, and bounded task retry.
- `powershell.exe ... Start-HeavenzFire-LocalStack.ps1 -VerifyOnly`: **exit 0**, all three services PASS, no service started.
- `git diff --check`: **exit 0**.
- Earlier verification attempts exposed two defects that were corrected: orchestrator/PeerLink health objects do not provide a `pid` field (launcher now uses the listening socket owner PID); a transient PeerLink health request timed out (the launcher fails closed if a listener cannot prove its service identity).
- No full service restart, model inference, or reboot was run.

- Found 10 `cloudflared tunnel --url http://127.0.0.1:18888` processes, each verified by exact process name and command line. Stopped only those 10 tunnel PIDs (2692, 3624, 6356, 8028, 14444, 23308, 24640, 26488, 30024, 31712). A subsequent read-only check found zero remaining `cloudflared` processes. MCP, orchestrator, and PeerLink listener PIDs remained unchanged and healthy on loopback. No Blender/Talk process was targeted.
- Final post-tunnel `-VerifyOnly`: exit 0, all 3 health checks PASS, `STARTED=0`, RAM 968 MB before / 883 MB after; later free-memory sample 902 MB.
## Reboot-proof boundary / next steps
- The launcher and logon task actions are installed, but actual reboot survival is **not yet proven**. A real reboot would terminate all desktop sessions; no reboot was attempted. Protected Blender/Talk sessions were not terminated.
- The first manual task-state read was immediate and captured `Running`/267009; retrieve a later terminal task result and verify the service PIDs remain stable.
- Verify PeerLink's task-run result and inspect its runtime logs if it continues to fail. Do not kill PID 18204; do not replace a listener unless an owner explicitly authorizes a controlled restart.
- Repeat `-VerifyOnly` after next owner-approved reboot/login, then record terminal task result, health identities, listener PIDs, and RAM.
- Do not claim reboot survival until that post-reboot evidence exists.

## Actions not performed
- Branch-only local commit created: `feat: add loopback local stack launcher`. Final SHA is available from `git rev-parse HEAD`; worktree clean.\n- No push, merge, PR, or workflow dispatch.
- The already-running MCP process still reports `shellEnabled=true`; it was not restarted. The repaired permanent-task action has no `-EnableShell` or `-ExposeTunnel` flags, so a future launcher-created MCP process uses the MCP launcher's default shell-disabled, no-tunnel mode.- No service restarts or process kills.
- No model downloads, external inference, tunnel exposure, spend, or external sends.



