# HeavenzFire unified local stack runtime

`start_stack.ps1` composes the existing HeavenzFire-owned components rather than replacing them:

1. Enforces at least 1,536 MiB free RAM before starting any service; the floor cannot be lowered. Local concurrency remains one.
2. Starts/reuses the user's MCP through `UnifiedField/PeerLink/Start-HeavenzFire-MCP.ps1` with shell and tunnel disabled. That launcher keeps its bearer material DPAPI CurrentUser-protected.
3. Starts the existing CANOPY/GUARDIAN stack, which supervises only its explicitly-owned PeerLink and orchestrator child processes.
4. Starts/reuses Avatar Body on loopback port 8799 and verifies its service identity.
5. Emits measured ports, PIDs, mode and RAM admission. It never claims reboot survival merely because startup succeeded.

Expected loopback endpoints: MCP 18888, PeerLink 18990, orchestrator 18797, Avatar Body 8799. CANOPY/GUARDIAN remain on their existing ports 18992-18994.

## Start

From the repository root in Windows PowerShell:

```powershell
.\services\stack-runtime\start_stack.ps1
```

Below 1,536 MiB free the launcher returns `FAIL_CLOSED_RAM_GATE` and exit code 23. It does not stop Blender, Talk, Ollama, or unrelated processes to make room. If a service identity or health check cannot be verified, startup fails rather than claiming success.

## Reboot recovery schedule

Register the current-user, limited-privilege task:

```powershell
.\services\stack-runtime\install-stack-task.ps1
```

The task runs at logon and repeats every five minutes. It refuses to replace an existing task with the same name. This is a recovery schedule, not proof of reboot survival. Reboot survival requires an actual reboot followed by inspection of task history, service health, PIDs and persistent receipt/checkpoint state.

## Avatar extension integration boundary

The existing Avatar Body service is an emulated, loopback service on 8799. Its health response reports mode, agent count, registry schema and `physicalActuationEnabled=false`. This launcher verifies and reports that service; the concurrent DevPlugin implementation still needs to expose those fields through its MCP `hf_dev_avatar_status` tool before the avatar is fully integrated into the plugin. Do not treat the launcher's JSON as plugin integration.

## Tests

```powershell
node --test .\services\stack-runtime\stack-runtime.test.cjs
```

These tests check policy wiring and task configuration. They do not execute service startup, install a scheduled task, or prove reboot recovery.

## Evidence limits

- Current RAM and service health must be measured at each launch.
- No external telemetry or online provider invocation is introduced by this wrapper.
- GitHub Actions matrix fanout and the shared provider quota lease remain owned by the concurrent `UnifiedField/OnlineSwarm` work. A local launcher cannot prove cloud inference.
