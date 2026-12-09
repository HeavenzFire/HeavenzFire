# HeavenzFire Local 16-Role Orchestrator

A loopback-only, local-model analysis coordinator for sixteen named specialist roles. It supports Ollama, llama.cpp's OpenAI-compatible local endpoint, and the authenticated HeavenzFire API gateway; it does not depend on browser extensions.

## What it is (and is not)

- Sixteen distinct role prompts dispatched to the configured local model; this is **not** evidence of sixteen independent model processes or separate GPT instances.
- At most four role calls run concurrently.
- No shell, filesystem, browser, network-navigation, or arbitrary tool execution is exposed to workers.
- Goals are proposals until a separate explicit approval request is received.
- Task snapshots are appended to a local JSONL ledger (`UnifiedField/LocalOrchestrator/data/tasks.jsonl` by default); set `HF_TASK_LEDGER_PATH` to choose another path.
- Ledger writes use an exclusive lock file, append-and-fsync, and torn-final-record recovery. A task found in `running` state at startup is marked failed with `process_interrupted_before_completion`; it is never silently rerun.
- Running a task sends prompts only to the configured loopback runtime endpoint; Ollama defaults to `http://127.0.0.1:11434`, while llama.cpp defaults to `http://127.0.0.1:18080`.
- The HTTP server refuses non-loopback bind addresses. Do not expose it directly to a LAN or Tailscale interface.

## Requirements

- Node.js 18 or later
- The current Windows setup uses the HeavenzFire OpenAI-compatible gateway on loopback at `http://127.0.0.1:11800`, backed by Ollama. The verified local model pool currently exposes `qwen3:0.6b` and `gemma3:1b`.
- Direct llama.cpp `llama-server` on loopback with a GGUF model is also supported.

## PowerShell 5.1 launch

From the repository root, use the guarded launcher:

```powershell
.\UnifiedField\LocalOrchestrator\Start-HeavenzFireLocalOrchestrator.ps1
```

The launcher validates the loopback gateway and active model from `model-pool.json`, provisions the API bearer token and approval HMAC key under the current Windows user's DPAPI protection, and starts the service on `127.0.0.1:18797`. It refuses to replace an unknown listener or bypass missing model validation.

Verify public process health:

```powershell
Invoke-RestMethod http://127.0.0.1:18797/health
```

The `/api/*` routes require the DPAPI-backed bearer token. Do not remove that boundary to make a local integration easier.

## Android Termux: one-command local runtime

From a complete repository checkout, install Node.js, curl, and the Termux `llama-server` package, and ensure the Qwen GGUF exists at the default model path. Then run:

```sh
bash UnifiedField/LocalOrchestrator/start-termux.sh
```

The launcher checks for an existing healthy llama.cpp endpoint before starting one, runs a real local chat-completions smoke test, starts the orchestrator on loopback, and verifies its provider/model health. It never kills an unrelated process or opens a network listener. Configure alternate paths with `HF_MODEL_PATH`, `HF_LLAMA_CPP_BIN`, and `HF_LLAMA_CPP_MODEL`; configure ports with `HF_LLAMA_CPP_PORT` and `HF_ORCHESTRATOR_PORT`.

The launcher backgrounds both services and writes logs/PIDs under `~/.cache/heavenzfire/unified-field`. This is not an Android boot-persistence guarantee: Android may stop Termux processes, and Termux:Boot or a foreground service requires a separate device-side setup and validation.

## Hosted model adapter through the existing HeavenzFire API

The orchestrator can keep its local scheduler, JSONL ledger, approvals, and UF-TCP gate while dispatching role calls through the existing authenticated HeavenzFire API. This reuses the provider adapters in `services/heavenzfire-api/server.cjs`; it does not create a second provider registry or expose provider credentials to the orchestrator.

Start the API on loopback with `HF_API_KEYS` configured and the desired provider credential configured in that API process. Then set these variables in the orchestrator's PowerShell process:

```powershell
$env:HF_ORCHESTRATOR_PROVIDER = 'heavenzfire-api'
$env:HF_GATEWAY_URL = 'http://127.0.0.1:18796'
$env:HF_GATEWAY_API_KEY = '<same local bearer token configured in HF_API_KEYS>'
$env:HF_GATEWAY_PROVIDER = 'openai'
$env:HF_GATEWAY_MODEL = 'gpt-4.1-mini'
node .\\UnifiedField\\LocalOrchestrator\\orchestrator.cjs
```

Use `HF_GATEWAY_PROVIDER` values supported by the API: `openai`, `gemini`, `ollama`, `anthropic`, `mistral`, `qwen`, `groq`, `openrouter`, or `custom`. Set `HF_GATEWAY_MODEL` to a model actually enabled for that provider. The gateway URL is restricted to HTTP loopback and the local bearer token is required. The orchestrator stores provider name, model, and returned request IDs with task execution metadata; it never stores the bearer token or provider API key.

The API key for OpenAI (or another hosted provider) remains only in the API server's environment/secret store. ChatGPT subscription access is not converted into API access or billing. This adapter connects to the configured provider API through the local gateway; it does not attach this ChatGPT web session's private runtime.

### Secure ARM32-to-ARM64 transport with Tailscale Serve

The orchestrator still binds only to `127.0.0.1`. Its gateway transport defaults to `loopback`; remote routing is opt-in and accepts only an HTTPS hostname under the `.ts.net` domain on the standard HTTPS port. TLS certificate validation remains enabled, redirects are rejected, and the existing gateway bearer token is required. This mode is intended for an ARM64 worker whose HeavenzFire API remains bound to its own loopback interface and is published only to the tailnet through Tailscale Serve. Do not set `HF_ALLOW_REMOTE_BIND=true` on the worker.

On the ARM64 worker, configure `services/heavenzfire-api/server.cjs` on `127.0.0.1:18796` with a long random `HF_API_KEYS` token and the chosen inference provider. Publish that loopback service with Tailscale Serve using its HTTPS listener (for example, `tailscale serve --bg --https=443 http://127.0.0.1:18796`). Confirm the Serve status and tailnet ACLs permit only the intended coordinator device. Do not use Funnel or expose the service to the public internet.

On the ARM32 coordinator, configure the Serve transport only when the worker is a supported Linux/Windows Serve host:

```sh
export HF_ORCHESTRATOR_PROVIDER=heavenzfire-api
export HF_GATEWAY_TRANSPORT=tailnet-https
export HF_GATEWAY_URL=https://ARM64-WORKER.TAILNET.ts.net
export HF_GATEWAY_API_KEY='same-long-random-token-configured-in-worker-HF_API_KEYS'
export HF_GATEWAY_PROVIDER=custom
export HF_GATEWAY_MODEL='the-exact-model-enabled-on-the-worker'
```

### Direct Android-to-Android Tailscale transport

Android's Tailscale app does not provide the `tailscale serve` CLI, but Tailscale devices can connect to services running on another device by its Tailscale IPv4 address and port. The API therefore has a separate `HF_TAILNET_ONLY=true` worker mode. It binds to `0.0.0.0` because Android's VPN interface may not be directly bindable from Termux, then rejects every non-loopback connection unless the source is an exact allowlisted Tailscale IPv4 address in `100.64.0.0/10`. Every non-loopback route, including `/health`, also requires the 32+ character bearer token. The Tailscale overlay provides WireGuard transport encryption; this mode must never be exposed through Funnel or a public port forward.

On the ARM64 Termux worker, set the coordinator phone's Tailscale IPv4 address in the allowlist:

```sh
export HF_API_KEYS='use-a-random-secret-at-least-32-characters-long'
export HF_TAILNET_ONLY=true
export HF_TAILNET_ALLOWED_CLIENTS='100.x.y.z'
export PORT=18796
node services/heavenzfire-api/server.cjs
```

On the ARM32 coordinator, point the existing orchestrator gateway adapter at the ARM64 worker's Tailscale IPv4 address:

```sh
export HF_ORCHESTRATOR_PROVIDER=heavenzfire-api
export HF_GATEWAY_TRANSPORT=tailnet-ip
export HF_GATEWAY_URL=http://100.a.b.c:18796
export HF_GATEWAY_API_KEY='same-secret-configured-on-the-worker'
export HF_GATEWAY_PROVIDER=custom
export HF_GATEWAY_MODEL='exact-model-served-by-the-worker-runtime'
```

The `100.x.y.z` values are placeholders: use the actual two device addresses shown in the Tailscale app/admin device list. The worker allowlist contains the ARM32 coordinator address; the coordinator URL contains the ARM64 worker address. Tailscale Android permits incoming connections by default, but the end-to-end TCP path must be verified from the coordinator before enabling inference. The worker runtime must separately expose an OpenAI-compatible `/v1/chat/completions` endpoint on its own loopback address; the API's `custom` provider can be configured with `HF_CUSTOM_API_BASE_URL=http://127.0.0.1:18888/v1`, `HF_CUSTOM_API_KEY`, and `HF_CUSTOM_MODEL` if port 18888 is confirmed to be that runtime. Do not assume port 18888 is healthy until `/v1/models` responds. The API gateway never executes shell commands on the worker.

Keep the token in the Termux environment or a protected local secret file; never commit it or paste it into chat. The `.ts.net` hostname is a placeholder until the worker's actual Tailscale DNS name is confirmed. This code path has deterministic policy tests, but a successful handshake and real inference still require both devices to be online and the exact hostname/model to be supplied. Tailscale Serve requires a supported Tailscale CLI host and HTTPS certificates enabled in the tailnet; current Tailscale documentation states there is no CLI support on Android. Therefore this Serve setup is for a Linux/Windows worker or a separate supported tailnet relay, **not a direct Android Termux worker**. For an Android-to-Android worker, use a dedicated authenticated peer listener bound to the device's Tailscale address and verify Android's inbound VPN routing before enabling it; do not substitute a public listener or Funnel. See the [Tailscale CLI support matrix](https://tailscale.com/docs/reference/tailscale-cli) and [Serve documentation](https://tailscale.com/docs/features/tailscale-serve).

## Quantum bridge API

The service exposes the Qiskit/statevector subsystem through two bearer-authenticated loopback endpoints:

- `GET /api/quantum/health`
- `POST /api/quantum/execute`

Execution accepts only declarative circuits and the explicit `statevector-simulator` or `qiskit-aer` backend. The Python runner is a fixed file under `UnifiedField/quantum`; model outputs are never executed. Limits are 12 qubits, 256 gates, 100,000 shots, 16 KiB input, 60-second timeout, and one active quantum job. Hardware is reported unavailable until a physical provider is separately configured.

The Orchestrator-33 adapter in the Pantheon repository can call these endpoints through its server-side `QuantumBridgeClient`. In the PowerShell session used to launch the Pantheon Node server, dot-source `Set-HeavenzFireQuantumBridgeEnvironment.ps1` first:

```powershell
. .\UnifiedField\LocalOrchestrator\Set-HeavenzFireQuantumBridgeEnvironment.ps1
# Then launch the Pantheon server from this same PowerShell process.
```

The helper decrypts the current user's DPAPI token in memory, verifies the authenticated quantum health endpoint, and exports `HF_ORCHESTRATOR_BEARER_TOKEN` plus `HF_UNIFIED_FIELD_ORCHESTRATOR_URL` to that PowerShell process and its child processes. It never prints or writes the token in plaintext. The TypeScript factory `createQuantumBridgeClientFromEnvironment()` reads these variables server-side; never prefix the token with `VITE_` or expose it to browser code.

The Orchestrator-33 logical slot 13 submits a circuit and slot 21 independently verifies the circuit fingerprint, result digest, simulator identity, and shot conservation. This is a real local simulator integration, not physical entanglement or QPU access.

## Task lifecycle

1. Submit a proposal: `POST /api/tasks` with JSON `{"goal":"Review a local change" }`.
2. Approval is a separate server-side trust boundary. The production entrypoint does not configure a trusted `approvalVerifier`, so approval returns HTTP 503 and task execution remains disabled by default.
3. After an independently reviewed OS-authenticated or signed approval verifier is configured by the operator, the approved task can be run with `POST /api/tasks/{id}/run`.
4. Inspect task state and results: `GET /api/tasks`.

PowerShell example:

```powershell
$proposal = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:18797/api/tasks' -ContentType 'application/json' -Body (@{goal='Review the Unified Field launch path and report risks.'} | ConvertTo-Json)
$proposal.task
# Approval is a separate, explicit action:
$taskId = $proposal.task.id
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:18797/api/tasks/$taskId/approve" -ContentType 'application/json' -Body '{"approve":true}'
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:18797/api/tasks/$taskId/run" -ContentType 'application/json' -Body '{}'
```

## Ternary verification boundary

A successful sixteen-role execution is an **analysis completion**, not an accepted result. The orchestrator records UF-TCP/0.2 as `ABSTAIN` until a separate verification request supplies evidence bound to the exact candidate commit.

When creating a code-review task, include its immutable candidate SHA:

```json
{ "goal": "Review candidate implementation", "candidateCommit": "40-character-git-commit-sha" }
```

After the task reaches `completed`, submit `POST /api/tasks/{id}/verify` with:
- `candidate_commit`, `reviewed_commit`, and `tested_commit`, all exactly equal to the task's candidate SHA;
- `proposer_id`, mandatory invariants, and the five required gates;
- a 64-character `evidence_sha256` digest;
- two verifier records with distinct IDs, identities, execution IDs, and isolation IDs, each bound to the same digest and decision `1`;
- counterexamples explicitly marked `refuted`, or an empty array.

The evaluator returns one deterministic ternary result:
- `+1 ACCEPT`: task becomes `verified`;
- `0 ABSTAIN`: task remains `completed` and cannot be treated as verified;
- `-1 REJECT`: task becomes `rejected`.

Missing candidate SHA, revision drift, incomplete evidence, unresolved counterexamples, or verifier disagreement abstains. A reproduced counterexample rejects. The policy checks structural provenance fields; those fields are not cryptographic proof that separate processes actually ran. External attestation remains necessary for high-assurance independence claims.

The endpoint does not authorize merges or deployments. Those remain separate human-approved operations. The regression suite exercises ACCEPT, ABSTAIN, and REJECT through the HTTP task lifecycle, not only as isolated policy-function calls. Existing tasks without a candidate SHA can still be executed for analysis, but cannot pass source-revision verification.

## Durable ledger behavior

- The ledger is an append-only JSONL event stream containing versioned task snapshots.
- A process obtains an exclusive sibling `.lock` file before reading or appending. Lock acquisition is bounded; stale locks are reclaimed only when the recorded owner process is no longer alive and the lock is older than the configured stale threshold.
- Each appended record is flushed with `fsync`. On startup, an incomplete final line is truncated; malformed complete records fail closed rather than being silently discarded.
- This is local-filesystem persistence, not a distributed database. Keep the ledger on a local disk, protect it with normal OS account permissions, and back it up with the application stopped.

## Tests

From the repository root:

```powershell
node --test .\UnifiedField\LocalOrchestrator\orchestrator.test.cjs
node --check .\UnifiedField\LocalOrchestrator\orchestrator.cjs
```

Tests inject a deterministic stub and do not require Ollama. A passing stub test verifies coordinator logic only; it does not prove live model quality or the target Windows machine's runtime status.

## Status semantics

`/health` means the coordinator process answers. `/api/agents` lists configured roles and explicitly labels them `AVAILABLE_ROLE_NOT_PROCESS_HEALTH`. Only a completed task with sixteen successful results establishes that all role calls returned for that task. Runtime, browser extension installation, and real Windows end-to-end integration still require local smoke tests.
