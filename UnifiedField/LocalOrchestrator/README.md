# HeavenzFire Local 16-Role Orchestrator

A loopback-only, local-model analysis coordinator for sixteen named specialist roles. It uses the existing Ollama runtime and does not depend on browser extensions.

## What it is (and is not)

- Sixteen distinct role prompts dispatched through the selected provider; this is **not** evidence of sixteen independent model architectures or separate GPT instances.
- PeerLink-backed execution may request up to 16 concurrent role calls. The effective value is clamped by online unleased peers and the local RAM governor (128 MiB estimated per in-flight role plus a 512 MiB reserve); no peer capacity or RAM headroom means no dispatch.
- Local Ollama remains separately constrained by `model-pool.json` (`resourcePolicy.maxParallel`, currently 1); llama.cpp remains single-slot. Requests above four role calls require an explicit capacity-approval flag supplied by the orchestrator after its reservation.
- Sixteen is a ceiling, not a claim that 16 workers are online or running.
- A separate CI worker-pool pilot at commit `cc7de638ab1de3864b6e4bd85b9f9321be837b67` exercised 100 host processes and 200 SHA-256 tasks: 51 peak concurrent handlers, 10.891 tasks/second, 200 completed, 0 failed, and evidence/measurement integrity true. This measures the lease/handler pool only; it does **not** demonstrate 100 concurrent model-inference agents or the workstation's RAM capacity.
- No shell, filesystem, browser, network-navigation, or arbitrary tool execution is exposed to workers.
- Goals are proposals until a separate explicit approval request is received.
- Task snapshots are appended to a local JSONL ledger (`UnifiedField/LocalOrchestrator/data/tasks.jsonl` by default); set `HF_TASK_LEDGER_PATH` to choose another path.
- Ledger writes use an exclusive lock file, append-and-fsync, and torn-final-record recovery. A task found in `running` state at startup is marked failed with `process_interrupted_before_completion`; it is never silently rerun.
- Local Ollama and llama.cpp requests stay on loopback. The authenticated gateway and PeerLink adapters may use their explicitly configured HTTPS tailnet transport; the orchestrator HTTP control server itself remains loopback-only.
- The HTTP server refuses non-loopback bind addresses. Do not expose it directly to a LAN or Tailscale interface.

## Requirements

- Node.js 18 or later
- Python 3.11 or later for the shared registry and quantum bridge (`HF_PYTHON_EXECUTABLE` may select the interpreter; default is `python` on Windows or `python3` on Unix)
- Local Ollama running on loopback with a model installed when using the default provider (default: `heavenzfire-runtime:latest`)

## PowerShell 5.1 launch

From the repository root:

```powershell
$env:HF_ORCHESTRATOR_HOST = '127.0.0.1'
$env:HF_ORCHESTRATOR_PORT = '18797'
$env:HF_LOCAL_MODEL = 'heavenzfire-runtime:latest'
$env:HF_OLLAMA_URL = 'http://127.0.0.1:11434'
$env:HF_PYTHON_EXECUTABLE = 'python'
node .\UnifiedField\LocalOrchestrator\orchestrator.cjs
```

In a second PowerShell window, verify status:

```powershell
Invoke-RestMethod http://127.0.0.1:18797/health
Invoke-RestMethod http://127.0.0.1:18797/api/agents
```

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

## Provider and runtime constraints

- `HF_ORCHESTRATOR_PROVIDER=ollama` selects the local Ollama dependency DAG.
- `HF_ORCHESTRATOR_PROVIDER=llama-cpp` selects the loopback OpenAI-compatible llama.cpp adapter. Its DAG uses a bounded 90-second default request timeout.
- `HF_ORCHESTRATOR_PROVIDER=heavenzfire-api` selects the authenticated local gateway. Set `HF_ORCHESTRATOR_EXECUTION_MODEL=dependency-dag` to use the 16-role DAG rather than the flat fallback.
- `HF_ORCHESTRATOR_PROVIDER=peerlink` selects the authenticated PeerLink coordinator. Configure `HF_PEERLINK_URL` and `HF_PEERLINK_TOKEN`; set `HF_ORCHESTRATOR_EXECUTION_MODEL=dependency-dag` to run the 16-role DAG through PeerLink. Use HTTPS for non-loopback tailnet endpoints.
- Ollama role-to-model assignments are validated against observed endpoint responses. The orchestrator does not unload models or enforce one-model residency; health reports that policy as advisory, not enforced.
- A topology plan is rechecked after the shared registry claim. If a valve closes during the claim window, the run is rejected before inference.
- Signed approval evidence is stored privately, omitted from public task responses, and reverified against the exact task ID and goal hash immediately before every run. Legacy approved snapshots without evidence are downgraded to `proposed`.
- Async observer/checkpoint failures fail the overall run without being added to the count of failed role executions.
- Role snapshots are emitted at running and terminal transitions so the task ledger records checkpoints before finalization. PeerLink DAG records retain each provider task ID and peer ID for traceability; these identifiers do not constitute independent verification.

## Task lifecycle

1. Submit a proposal: `POST /api/tasks` with JSON `{"goal":"Review a local change" }`.
2. Explicitly approve it using task-bound evidence accepted by the configured trusted approval verifier. A self-asserted `{"approve":true}` is not sufficient; without a verifier the endpoint fails closed with HTTP 503.
3. Run it: `POST /api/tasks/{id}/run`.
4. Inspect results: `GET /api/tasks`.

PowerShell example:

```powershell
$proposal = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:18797/api/tasks' -ContentType 'application/json' -Body (@{goal='Review the Unified Field launch path and report risks.'} | ConvertTo-Json)
$proposal.task
# Approval is separate. Obtain a signed, task-bound payload from the trusted
# approval workflow configured for this host; never fabricate approvalEvidence.
$taskId = $proposal.task.id
$approvalPayload = Get-Content -Raw -LiteralPath $env:HF_APPROVAL_PAYLOAD_FILE
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:18797/api/tasks/$taskId/approve" -ContentType 'application/json' -Body $approvalPayload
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



## Quota-aware hosted inference scheduling

Quota scheduling is enabled only when `HF_QUOTA_BRAINS_JSON` is configured (or `quotaBrains` is supplied to `createOrchestrator`). It routes hosted gateway role calls across configured GPT/OpenAI, Gemini, and Muse brain entries, filters unhealthy or capability-incompatible entries, and accounts provider-reported `usage.total_tokens` when it fits within the conservative reservation. Otherwise a successful call is charged at its reserved estimate. No provider credentials are copied into quota configuration.

The default policy has a 68% soft threshold and a 74% hard ceiling per configured brain. Muse is additionally capped at 2% of aggregate configured hard-budget units. Requests that cross a soft threshold are retained in a deadline-ordered deferral queue; expired requests fail explicitly. When a reservation is released, queued work is reconsidered and routed to a healthy fallback where possible. A missing quota configuration leaves the existing gateway path unchanged and reports `quota.enabled=false` in health; it does not pretend to know provider account balances.

Example configuration (replace the illustrative limits with current provider quota units; units are token budgets, not currency):
```powershell
$env:HF_QUOTA_BRAINS_JSON = '{"gpt":{"provider":"openai","model":"gpt-4.1-mini","budgetUnits":1000000,"remainingUnits":1000000,"capabilities":["chat","code"]},"gemini":{"provider":"gemini","model":"gemini-2.5-flash","budgetUnits":1000000,"remainingUnits":1000000,"capabilities":["chat","code"]},"muse":{"provider":"openai","model":"<muse-model-enabled-on-openai-adapter>","budgetUnits":100000,"remainingUnits":100000,"capabilities":["chat"]}}'
```
`muse` is a quota-accounting brain label, not a gateway provider name; its `provider` must be one of the existing supported gateway adapters (`openai`, `gemini`, `ollama`, `anthropic`, `mistral`, `qwen`, `groq`, `openrouter`, or `custom`) and the selected model must be enabled there. The configured `budgetUnits` and `remainingUnits` must be refreshed from authoritative provider quota data; the scheduler does not scrape provider accounts. Provider calls are still made through the existing authenticated gateway, which must permit each selected provider/model. The 74% ceiling is a safety allocation policy, not a promise that provider quota resets on a particular calendar date.

## Authenticated PeerLink worker transport

The 16-role dependency DAG dispatches bounded inference requests through the authenticated PeerLink hub and worker agents. The controller measures live worker availability and caps concurrent roles to the lesser of the manifest limit and available peers. See [PEERLINK-WORKERS.md](PEERLINK-WORKERS.md) for secure controller and worker setup.

## Signed task approval (opt-in)

The default remains fail-closed: a task is a proposal until a separately verified approval is supplied. The LocalOrchestrator can use the Ed25519 approval broker when both `HF_APPROVAL_PUBLIC_KEY_FILE` and `HF_APPROVAL_STATE_DIR` are configured. The public key is read by the service; the private key remains in the operator-controlled signing process and must stay outside the repository. Replay markers are written per service under the configured state root. The existing DPAPI/HMAC verifier remains the fallback when no Ed25519 public-key file is configured.

`node UnifiedField/FieldCore/approval-cli.cjs keygen <protected-directory>` provisions a key pair; `approval-cli.cjs sign <private-key.pem> <request.json> <output.json>` signs one action-bound, subject-bound approval. Do not run key generation or signing as an agent/model, and do not put private keys in repository files, CI secrets, or logs. See `UnifiedField/FieldCore/ED25519-APPROVAL-BROKER.md` for the contract and host-validation gates.

The TaskInbox service now defaults to loopback port 18799, separate from the authenticated API gateway on 18796. It can submit a UUID task ID that the LocalOrchestrator carries through its approval/run lifecycle; IDs are validated and cannot be reused.


## Capacity-aware admission

Approved task execution reserves bounded worker capacity before the task is moved to `running`. The health response and completed execution record include the versioned capacity plan. If memory headroom is below the configured reserve or memory telemetry is unavailable, execution returns `503 capacity_unavailable`; the task remains approved and no role is dispatched. Defaults are 512 MiB reserved memory and 128 MiB estimated working allowance per worker. Configure `HF_CAPACITY_MAX_WORKERS`, `HF_CAPACITY_RESERVE_MEMORY_MB`, and `HF_CAPACITY_MEMORY_PER_WORKER_MB`. These values are admission estimates, not measured model footprints. Reservations are shared only within the same Node.js process.

## Shared execution primitive

Independent flat fan-out uses `shared/runtime/bounded-runner.cjs`, which preserves input order, isolates individual worker failures, and exposes active-worker telemetry. The sixteen-role dependency DAG, shared-registry lease, trusted approval verifier, and PeerLink backend capacity checks remain owned by their existing components; the shared worker pool does not replace those admission or dependency controls. See `shared/runtime/README.md` for the shared policy and benchmark limits.
