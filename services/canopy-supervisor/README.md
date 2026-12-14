# CANOPY + ROOTKEEPER + GUARDIAN — local-first continuity stack

A local-only reliability and continuity layer for HeavenzFire.

- CANOPY monitors Ollama, PeerLink, the 16-role orchestrator, Rootkeeper, and Guardian.
- ROOTKEEPER stores content-addressed snapshots of local service/task/lease ledgers with a SHA-256 hash-chained manifest.
- GUARDIAN supervises only explicitly configured, repository-contained Node services. It restarts its own child processes after process exit or three consecutive failed health probes, using bounded exponential backoff and a circuit breaker.
- All service APIs bind to 127.0.0.1 and are read-only.
- No telemetry, cloud calls, remote listeners, arbitrary shell commands, auto-approval, or task dispatch.

## Start the local stack (Windows)

From the repository root in PowerShell:

```powershell
.\services\canopy-supervisor\start-canopy-stack.ps1
```

The launcher:
- Starts or reuses Ollama and the Guardian supervisor.
- Guardian manages PeerLink, the 16-role orchestrator, Rootkeeper, and CANOPY; it restarts only child processes it created.
- Binds every service to 127.0.0.1 and refuses to take over ports owned by unrecognized processes.
- Creates three random local secrets and stores them as Windows DPAPI CurrentUser-encrypted files under %LOCALAPPDATA%\HeavenzFire\Canopy\secrets.
- Keeps secret plaintext out of files, command-line arguments, and repository history; each managed child receives only its own required secret.
- Does not create remote peers, dispatch tasks, or execute agent work.

## Install the continuity task (optional, user-session only)

```powershell
.\services\canopy-supervisor\install-canopy-task.ps1
```

Registers a current-user, limited-privilege Scheduled Task. It starts the stack at sign-in and checks every five minutes for a stopped Guardian process for one year, including on battery power. Guardian checks its managed Node services every two seconds while running. The task does not run while logged out, does not elevate, and does not expose services to the network.

Remove the scheduled task without stopping running services:

```powershell
.\services\canopy-supervisor\remove-canopy-task.ps1
```

## Local endpoints

| Service | Loopback endpoint |
|---|---|
| Ollama | 127.0.0.1:11434 |
| PeerLink | 127.0.0.1:18990 |
| Orchestrator | 127.0.0.1:18797 |
| CANOPY | 127.0.0.1:18992 |
| ROOTKEEPER | 127.0.0.1:18993 |
| GUARDIAN | 127.0.0.1:18994 |

Each monitor exposes read-only GET /health and GET /snapshot endpoints where implemented.

## Verify

```powershell
node --check .\services\canopy-supervisor\supervisor.cjs
node --check .\services\canopy-supervisor\rootkeeper.cjs
node --check .\services\canopy-supervisor\guardian.cjs
node --test .\services\canopy-supervisor\supervisor.test.cjs .\services\canopy-supervisor\rootkeeper.test.cjs .\services\canopy-supervisor\guardian.test.cjs .\UnifiedField\PeerLink\peerlink.test.cjs .\UnifiedField\LocalOrchestrator\orchestrator.test.cjs
```

Rootkeeper does not delete snapshots; content objects are deduplicated and retained locally. Missing ledgers are reported until their source service writes its first record. The scheduled task recovers a stopped Guardian; Guardian restarts its own child processes. It cannot recover a machine power loss, an unavailable disk, a hung Ollama process, or a failed Windows logon. Reboot and restore drills remain required.