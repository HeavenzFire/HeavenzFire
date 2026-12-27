# PeerLink-backed 16-role workers

This branch connects the existing LocalOrchestrator dependency DAG to the existing PeerLink hub/agent transport. It does not create sixteen independent model processes: the sixteen entries remain specialist roles. A PeerLink peer is an actual remote inference worker process.

## Controller (Windows PowerShell 7)

Run the hub in one terminal. Generate the secret locally and keep it only in the process environment:

```powershell
$env:HF_PEERLINK_TOKEN = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
$env:HF_PEERLINK_HOST = '127.0.0.1'
$env:HF_PEERLINK_PORT = '18990'
node .\UnifiedField\PeerLink\peerlink.cjs hub
```

In a second terminal on the controller, set the same token through a protected local secret store (do not copy it into source control or chat), then start the 16-role orchestrator:

```powershell
$env:HF_PEERLINK_URL = 'http://127.0.0.1:18990'
$env:HF_PEERLINK_MODEL = 'heavenzfire-runtime:latest'
$env:HF_ORCHESTRATOR_PROVIDER = 'peerlink'
$env:HF_ORCHESTRATOR_HOST = '127.0.0.1'
$env:HF_ORCHESTRATOR_PORT = '18797'
node .\UnifiedField\LocalOrchestrator\orchestrator.cjs
```

The controller requires `HF_PEERLINK_TOKEN` to be set in this second process as well. For a remote worker, use a reachable HTTPS hub origin; do not expose the loopback HTTP hub directly to a LAN or the internet.

## Worker node

On each authorized compute node, configure its own local inference endpoint and model. The worker initiates outbound HTTPS to the hub; inference remains loopback-only on that node.

```powershell
.\UnifiedField\PeerLink\Start-HeavenzFire-RemoteWorker.ps1 `
  -HubUrl 'https://YOUR-HTTPS-HUB/' `
  -PeerId 'zdh-worker-01' `
  -InferenceUrl 'http://127.0.0.1:11434' `
  -Model 'qwen2.5:0.5b'
```

The launcher installs no packages automatically: Ollama and Node.js must already be present. With the default loopback Ollama endpoint, it starts `ollama serve` when needed, pulls the selected model, verifies that the model is installed, then starts the inference-only PeerLink agent. Use `-SkipBrainProvision` only when Ollama and the model have already been provisioned. A custom OpenAI-compatible loopback endpoint can still be supplied with `-InferenceUrl`.

Use a unique peer ID per worker process. A second process cannot register under an already-active peer ID.

## Execution contract

- The orchestrator continues to require task-bound trusted human approval before execution.
- PeerLink transports only bounded `inference.chat` requests. It does not grant shell, filesystem, browser, Git, or privileged execution to the worker.
- DAG dependencies and role-specific output checks remain in the 16-role orchestrator.
- The controller reads the hub's `peers_online` and `active_leases` before each run. Concurrent role dispatch is capped at `min(manifest.maxParallel, peers_online - active_leases)` (maximum four). One available peer means one active role; additional connected peers increase concurrency only when actually available. A run is held with HTTP 503 when no worker is available.
- Role completion is analysis completion, not semantic acceptance. UF-TCP remains ABSTAIN until separate evidence-bound verification passes.
- PeerLink hub health and the orchestrator health endpoint are separate: a configured URL/token does not prove a worker is connected. Confirm the hub reports `peers_online >= 1` before submitting a live run.

## Validation

```powershell
node --check .\UnifiedField\LocalOrchestrator\orchestrator.cjs
node --test .\UnifiedField\LocalOrchestrator\orchestrator.test.cjs
node --test .\UnifiedField\PeerLink\peerlink.test.cjs
```

The orchestrator test injects a deterministic worker transport to validate routing, approval, DAG execution, and fail-closed configuration. It does not claim a live peer or model inference. A real worker round trip must be verified separately on the target machine.
