# HeavenzFire API (initial foundation)

A local-first API layer owned by HeavenzFire. It presents one authenticated interface over Gemini, local Ollama, OpenAI, Anthropic Claude, Mistral, Qwen, Groq, OpenRouter, and an optional custom OpenAI-compatible endpoint. Gemini's API remains a provider; this service, its auth contract, routing and local integration are ours.

## Routes

- `GET /health` — minimal unauthenticated health/configuration status; never returns secret values.
- `GET /v1/models` — authenticated model list.
- `POST /v1/chat/completions` — authenticated chat endpoint with an OpenAI-style response envelope.
- `POST /v1/generate` — authenticated simple text-generation endpoint.
- `POST /v1/swarm/run` — authenticated 16-role specialist fan-out using the configured provider adapters; maximum concurrency 16.
- `POST /v1/mesh/run` — authenticated parallel Qwen/Muse/Gemini/GPT evaluation with `superposition`, `collapse-fast`, and `collapse-consensus` modes.

Requests to protected routes require `Authorization: Bearer <HF_API_KEYS entry>`.

Example:

```powershell
$env:HF_API_KEYS = 'replace-with-a-long-random-token'
$env:GEMINI_API_KEY = 'set-this-only-in-your-local-shell-or-secret-store'
$env:HF_HOST = '127.0.0.1'
$env:PORT = '18796'
node .\server.cjs
```

Then, from another PowerShell window:

```powershell
$headers = @{ Authorization = 'Bearer replace-with-a-long-random-token' }
Invoke-RestMethod http://127.0.0.1:18796/health
$body = @{ model = 'gemini-2.5-flash'; messages = @(@{ role = 'user'; content = 'Reply exactly HEAVENZFIRE_API_OK' }) } | ConvertTo-Json -Depth 8
Invoke-RestMethod http://127.0.0.1:18796/v1/chat/completions -Method Post -Headers $headers -ContentType 'application/json' -Body $body
```

Choose `provider` explicitly in the request: `gemini`, `ollama`, `openai`, `anthropic`, `mistral`, `qwen`, `groq`, `openrouter`, or `custom`. For example, set `provider = 'ollama'` to route locally. Mistral, Groq, and OpenRouter use OpenAI-compatible chat-completions requests; Qwen uses the same protocol but requires the correct region/workspace-specific `QWEN_BASE_URL`. Claude uses Anthropic's native Messages API. Provider credentials are independent and must be configured in the server environment. The server defaults to loopback and refuses non-loopback binding unless `HF_ALLOW_REMOTE_BIND=true` is explicitly set. Do not set that flag on a public host without a TLS reverse proxy, authentication, network controls, and an operational secret manager.

## Launch a local GPT-6-family session on Windows

From this directory in Windows PowerShell 5.1 or newer:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\Start-HeavenzFire-GPT.ps1
```

The launcher asks for an OpenAI API key using hidden input on first use, validates it against the OpenAI model-list endpoint, and proceeds only if that key can see at least one `gpt-6` / `gpt-6.*` / `gpt-6-*` model ID. It lets you select an exposed model. The key and local bearer token are stored using Windows DPAPI for the current Windows user, never committed to this repository, and are passed to the Node server through its process environment—not command-line arguments. The gateway binds to `127.0.0.1:18796`, and the launcher stops the gateway when you type `/exit`.

The OpenAI adapter uses the Responses API and wraps the text response in the local chat-completions envelope. A successful model-list check proves key authentication and model listing, **not** that every listed model is enabled for inference; the first prompt is the actual inference test. If no GPT-6-family model is listed, the script stops rather than silently substituting Ollama or another model.

**Billing:** ChatGPT subscriptions and OpenAI API usage are billed separately. The launcher does not send an inference request until you enter a prompt. Check API project billing, limits, and model access before using it. This connects a local client to a hosted API model; it does not download GPT weights or provide desktop-control tools by itself.

## Multi-model mesh

The mesh endpoint defaults to four independent branches:

- Qwen: local Ollama model `qwen2.5:0.5b` (override with `QWEN_LOCAL_MODEL`).
- Muse: a creative-response role implemented using local Ollama `gemma3:1b` (override with `MUSE_MODEL`). Muse is a workflow persona/model alias, not a separately verified external service. This local alias is separate from any legacy Muse avatar identity/prompts and from Zachary Dakota Hulse's digital mirror; it has no owner-approval or technical-signoff authority.
- Gemini: Gemini API using `GEMINI_API_KEY` and `GEMINI_MODEL`.
- GPT: OpenAI Responses API using `OPENAI_API_KEY` and `GPT_MODEL` or `OPENAI_MODEL`.

Example:

```powershell
$headers = @{ Authorization = 'Bearer replace-with-a-long-random-token' }
$body = @{
  prompt = 'Review this design. Separate verified facts, assumptions, and risks.'
  mode = 'collapse-consensus'
} | ConvertTo-Json -Depth 8
Invoke-RestMethod http://127.0.0.1:18796/v1/mesh/run -Method Post -Headers $headers -ContentType 'application/json' -Body $body
```

Modes:
- `superposition`: classical parallel fan-out; returns all successful responses and failures.
- `collapse-fast`: returns the first non-empty successful response. Current provider adapters do not accept a shared cancellation signal, so losing requests are **not** aborted and may continue until their own timeout.
- `collapse-consensus`: computes lexical Jaccard agreement scores between responses, then asks a synthesis model (local Qwen by default) to preserve consensus and disagreement. Agreement scores are not calibrated probabilities, factual verification, or quantum interference.

This is quantum-inspired terminology for ordinary classical concurrency and text comparison. No quantum hardware, quantum state, amplitude, or entanglement is involved. The mesh makes up to four model calls, plus one synthesis call in consensus mode. Provider availability, latency, API quotas, and billing depend on local configuration and provider accounts. Muse is currently a local Gemma-backed persona; it does not imply integration with a separate Muse service.

## Agent swarm

The authenticated swarm endpoint accepts a JSON object:

```json
{
  "mission": "Review the Unified Field task orchestration design.",
  "provider": "openai",
  "model": "gpt-6",
  "maxAgents": 16,
  "concurrency": 16,
  "maxOutputTokens": 512,
  "context": "Optional bounded operator-supplied context."
}
```

Send it to `POST /v1/swarm/run` with the same `Authorization: Bearer <HF_API_KEYS entry>` header used by the other protected routes. Provider credentials stay in the API process environment. The route fans out up to 16 specialist role prompts through the existing provider adapters, with at most sixteen simultaneous calls. Each provider request receives a server-enforced output ceiling (64–2048 tokens; default 512). Individual agent failures are isolated and included in the run report. JSON evidence reports are written beneath `state/swarm` by default; set `HF_SWARM_STATE_DIR` to choose another state directory.

This is bounded multi-call orchestration, not 16 separate model instances. The initial workers only reason over the supplied mission/context: they do not have GitHub write access, shell access, browser control, or arbitrary tool execution. Add tool capabilities through separately permissioned adapters with approval and audit boundaries.

## Development and tests

Requires Node.js 18+ (native `fetch`). No third-party runtime dependency.

```powershell
npm test
npm start
```

Tests exercise health redaction, authentication, model listing and request validation without calling a paid provider.

## Security / current limitations

- This is an initial single-process service, not yet production-deployed.
- API tokens are provided through the process environment; use a secret store or OS-protected configuration for persistent deployments.
- Rate limiting, per-client quotas, durable audit logging, OAuth, GitHub App JWT/installation-token flows, TLS hosting and cloud deployment are not implemented in this first slice.
- Muse is currently a local Gemma-backed workflow persona in the multi-model mesh, not a separately verified service integration. Monica is not enabled as a named adapter; its endpoint, authentication, and permitted integration method must be verified first.
- Do not expose the API publicly until those controls and provider error handling have been reviewed.
- Never put Gemini keys, GitHub private keys, OAuth client secrets, or API bearer tokens in frontend code or repository files.


## Optional exact-peer Tailscale IPv4 mode

The default listener remains loopback on `127.0.0.1:18796`. Leave `HF_TAILNET_ONLY` unset for same-device use.

For a device that cannot run Tailscale Serve, `HF_TAILNET_ONLY=true` enables a narrow direct tailnet listener. It binds internally to `0.0.0.0`, but every non-loopback request is rejected unless the kernel-observed source IPv4 is both within `100.64.0.0/10` and an exact member of `HF_TAILNET_ALLOWED_CLIENTS`. Non-loopback health requests also require a bearer token. Every `HF_API_KEYS` entry must be at least 32 characters. This mode does not use the broad `HF_ALLOW_REMOTE_BIND` switch.

Keep key values in the operator's protected environment. Do not put them in repository files, browser payloads, task JSON, logs, or chat. Do not expose this listener through public port forwarding or Tailscale Funnel. A unit test with an injected source-address resolver is not evidence of actual two-device connectivity; verify the source address observed by the service before relying on the mode. No public deployment or network reachability is implied by these code changes.


## Shared execution primitive

The API swarm and Unified Field LocalOrchestrator use `shared/runtime/bounded-runner.cjs` for independent fan-out. It preserves input order, enforces the worker ceiling, isolates per-item failures, and exposes active-worker telemetry without allowing telemetry callbacks to interrupt work. Dependency-DAG execution and resource-aware backend leasing retain their own schedulers and admission semantics.

## Capacity-aware swarm admission

The API creates one capacity governor per server process and shares it across swarm requests. Effective concurrency is bounded by the request, service configuration, available memory after the protected reserve, and backend slots. Run reports record requested/effective concurrency and the versioned capacity plan. If memory telemetry is unavailable or the reserve cannot be maintained, the route returns `503 capacity_unavailable` before dispatching agents.

Defaults are 512 MiB reserved memory and a 128 MiB estimated working allowance per worker. Configure `HF_CAPACITY_MAX_WORKERS`, `HF_CAPACITY_RESERVE_MEMORY_MB`, and `HF_CAPACITY_MEMORY_PER_WORKER_MB`. The per-worker value is an admission estimate, not a measured model footprint. Reservations are process-local; separate Node processes and devices do not share them. See `shared/runtime/README.md` for the full contract and benchmark limits.
