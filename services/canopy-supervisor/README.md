# CANOPY Supervisor — local-first foundation

CANOPY is the local service-health and continuity supervisor for HeavenzFire.

- Probes only configured loopback HTTP endpoints: Ollama, PeerLink, and the local orchestrator.
- Writes append-only JSONL observations with a SHA-256 hash chain and fsync.
- Exposes read-only GET /health and GET /snapshot on 127.0.0.1:18992.
- Refuses non-loopback targets and non-loopback API binding.
- No telemetry, cloud calls, shell execution, process restarts, task approvals, or writes to monitored services.

## Run (Node.js 20+)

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

A successful probe proves only that the configured local endpoint responded. It does not prove worker correctness, independent consensus, reboot persistence, or disaster recovery. Restart automation, Windows service registration, remote peers, and durable key custody remain separate acceptance gates.