# CANOPY Supervisor — local-first foundation

CANOPY is the local service-health and continuity supervisor for HeavenzFire.

- Probes only configured loopback HTTP endpoints: Ollama, PeerLink, and the local orchestrator.
- Writes append-only JSONL observations with a SHA-256 hash chain and fsync.
- Exposes read-only GET /health and GET /snapshot on 127.0.0.1:18992.
- Refuses non-loopback targets and non-loopback API binding.
- No telemetry, cloud calls, shell execution, process restarts, task approvals, or writes to monitored services.

## Start the local stack (Windows)

From the repository root in PowerShell:

```powershell
.\services\canopy-supervisor\start-canopy-stack.ps1
```

The launcher:
- Starts or reuses Ollama, PeerLink, the 16-role orchestrator, and CANOPY.
- Binds every service to 127.0.0.1 only.
- Creates three random local secrets and stores them as Windows DPAPI CurrentUser-encrypted files under %LOCALAPPDATA%\HeavenzFire\Canopy\secrets.
- Keeps secret plaintext out of files, command-line arguments, and repository history.
- Refuses to take over a monitored port owned by an unrecognized process.
- Does not create remote peers, dispatch tasks, or execute agent work.

## Install the continuity task (optional, user-session only)

To start the stack at sign-in and check for stopped processes every five minutes:

```powershell
.\services\canopy-supervisor\install-canopy-task.ps1
```

This registers a current-user, limited-privilege Scheduled Task. It runs at sign-in and repeats every five minutes for one year, including on battery power. It does not run while the user is logged out, does not elevate, and does not expose services to the network. Remove the scheduled task without stopping running services with:

```powershell
.\services\canopy-supervisor\remove-canopy-task.ps1
```

## Manual monitor commands

Node.js 20+:

```powershell
node .\services\canopy-supervisor\supervisor.cjs
node .\services\canopy-supervisor\supervisor.cjs --serve
Invoke-RestMethod http://127.0.0.1:18992/health
Invoke-RestMethod http://127.0.0.1:18992/snapshot
```

State defaults to %LOCALAPPDATA%\HeavenzFire\Canopy. Override with HF_CANOPY_STATE_DIR.

## Verify

```powershell
node --check .\services\canopy-supervisor\supervisor.cjs
node --test .\services\canopy-supervisor\supervisor.test.cjs
```

A successful probe proves only that the configured local endpoint responded. It does not prove worker correctness, independent consensus, reboot persistence, or disaster recovery. The five-minute launcher repairs process-exit outages, not a process that remains alive but is internally hung. Remote peers and disaster-recovery restore drills remain separate acceptance gates.