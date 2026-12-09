# HeavenzFire API (initial foundation)

A local-first API layer owned by HeavenzFire. It presents one authenticated interface over Gemini, local Ollama, OpenAI, Anthropic Claude, Mistral, Qwen, Groq, OpenRouter, and an optional custom OpenAI-compatible endpoint. Gemini's API remains a provider; this service, its auth contract, routing and local integration are ours.

## Routes

- `GET /health` — minimal unauthenticated health/configuration status; never returns secret values.
- `GET /v1/models` — authenticated model list.
- `POST /v1/chat/completions` — authenticated chat endpoint with an OpenAI-style response envelope.
- `POST /v1/generate` — authenticated simple text-generation endpoint.
- `POST /v1/swarm/run` — authenticated 16-role specialist fan-out using the configured provider adapters; maximum concurrency 16.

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

## Shared execution primitive

The API swarm and Unified Field LocalOrchestrator use `shared/runtime/bounded-runner.cjs` for independent fan-out. It preserves input order, enforces the configured worker ceiling, isolates per-item failures, and exposes active-worker telemetry without allowing telemetry callbacks to interrupt work. Dependency-DAG execution and resource-aware backend leasing remain separate schedulers because they have additional admission and dependency semantics.

## Capacity-aware swarm admission

The swarm uses `shared/runtime/capacity-governor.cjs` before dispatch. Its effective worker count is bounded by the request, service configuration, available memory after a protected reserve, and configured backend slots. The run report records the requested and effective concurrency plus the versioned capacity plan. If the memory reserve cannot be maintained or resource telemetry is unavailable, the API returns `503 capacity_unavailable` without dispatching agents.

Defaults are 512 MiB reserved memory and a 128 MiB estimated working allowance per worker. Tune `HF_CAPACITY_MAX_WORKERS`, `HF_CAPACITY_RESERVE_MEMORY_MB`, and `HF_CAPACITY_MEMORY_PER_WORKER_MB` for the host. The per-worker value is a conservative admission estimate, not a measured model footprint. Capacity reservations are shared within the same Node process only; they do not coordinate separate services or devices. See [`shared/runtime/README.md`](../../shared/runtime/README.md) for the full contract and benchmark limits.

## Security / current limitations

- This is an initial single-process service, not yet production-deployed.
- API tokens are provided through the process environment; use a secret store or OS-protected configuration for persistent deployments.
- Rate limiting, per-client quotas, durable audit logging, OAuth, GitHub App JWT/installation-token flows, TLS hosting and cloud deployment are not implemented in this first slice.
- Muse and Monica are not enabled as named adapters: their service-specific API endpoints, authentication methods and permitted integration methods must be verified first. If they provide a compatible endpoint, the optional `custom` adapter may be usable after testing.
- Do not expose the API publicly until those controls and provider error handling have been reviewed.
- Never put Gemini keys, GitHub private keys, OAuth client secrets, or API bearer tokens in frontend code or repository files.
