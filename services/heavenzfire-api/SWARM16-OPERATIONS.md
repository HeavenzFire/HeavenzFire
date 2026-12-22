# Swarm16 online / hybrid / offline runtime

Attribution: Zachary Dakota Hulse, a.k.a. HeavenzFire.

## Scope and honest capability labels

The runtime reuses the canonical 16 specialist roles in agent-swarm.cjs: Coordinator, Architecture, Security, Reliability, Testing, Performance, Resource Governance, Persistence, Observability, API Integration, Task Ledger, Privacy, Documentation, Integration, Independent Review, and Implementation Planning.

These are role slots and objectives, not 16 separate autonomous identities or model instances. At startup their configured capability is local_deterministic. A result is labeled live_llm and carries provider/model only after a configured provider call returns non-empty output and verified provider/model labels. Local results are explicitly local_deterministic; failures and cancellations are not_completed / not_run.

## Modes

- **Offline (default):** deterministic local workers only. No provider dispatcher is created and no network call is made. The built-in local worker runs role-specific deterministic keyword and input-inventory checks and returns an evidence-gap checklist. It is not an LLM, does not perform semantic reasoning, and does not claim external research or code execution.
- **Online:** all 16 roles are dispatched to the explicitly configured live provider. Missing provider/model/credentials fail closed. No local substitution occurs.
- **Hybrid:** live provider calls are attempted with bounded retries and timeouts. If unavailable or incompletely configured, each role falls back to a deterministic local worker and records fallback=true plus the reason.

The runtime sends one task per role and bounds simultaneous tasks globally. The offline rule packs cover all 16 roles but provide heuristic triage only, not expert conclusions. This is not evidence of 16 independent model instances.

## Start the self-hosted console

Node.js 18+; no package installation required. Set an API key before starting:

```sh
HF_API_KEYS=replace-with-a-long-random-key node swarm16-server.cjs
```

Open http://127.0.0.1:18798. PowerShell:

```powershell
$env:HF_API_KEYS='replace-with-a-long-random-key'
node .\swarm16-server.cjs
```

The server binds to loopback by default. It refuses non-loopback binding unless HF_ALLOW_REMOTE_BIND=true is explicitly set; only do so behind an authenticated TLS reverse proxy. GET /health is read-only. POST /v1/swarm16/run requires Authorization: Bearer plus the HF_API_KEYS value.

The server creates one runtime/scheduler per process, so the configured concurrency limit is shared across simultaneous HTTP requests. Mode, provider, concurrency, timeout, and retry limits are server environment configuration; request bodies cannot override them.

## Provider configuration

```sh
# Offline: default; no provider variables required
HF_SWARM_MODE=offline node swarm16-server.cjs

# OpenAI online (explicit external provider opt-in)
HF_SWARM_MODE=online HF_SWARM_PROVIDER=openai HF_SWARM_MODEL=YOUR_MODEL OPENAI_API_KEY=YOUR_KEY HF_API_KEYS=YOUR_LOCAL_API_KEY node swarm16-server.cjs

# Ollama online (loopback by default)
HF_SWARM_MODE=online HF_SWARM_PROVIDER=ollama HF_SWARM_MODEL=YOUR_INSTALLED_MODEL HF_API_KEYS=YOUR_LOCAL_API_KEY node swarm16-server.cjs

# Hybrid: try OpenAI, then local deterministic fallback
HF_SWARM_MODE=hybrid HF_SWARM_PROVIDER=openai HF_SWARM_MODEL=YOUR_MODEL OPENAI_API_KEY=YOUR_KEY HF_API_KEYS=YOUR_LOCAL_API_KEY node swarm16-server.cjs
```

Optional limits: HF_SWARM_MAX_CONCURRENCY (1–16; default 4), HF_SWARM_TIMEOUT_MS (1–300000; default 30000), HF_SWARM_MAX_ATTEMPTS (1–5; default 2), HF_SWARM_HOST (default 127.0.0.1), and HF_SWARM_PORT (default 18798). OPENAI_BASE_URL and OLLAMA_BASE_URL may override provider endpoints. Never commit keys or secrets.

Programmatic use:

```js
const { createSwarmOrchestrator } = require('./swarm16-runtime.cjs');
const swarm = createSwarmOrchestrator();
const handle = swarm.submit({ mission: 'Review a task contract' });
const status = handle.status();
handle.cancel('operator request'); // optional
const report = await handle.wait();
console.log(swarm.health(), report.counts, report.results);
```

## Role capability table

| Role | Offline | Online, configured | Hybrid fallback |
|---|---|---|---|
| Coordinator | Local deterministic | Live provider call | Local deterministic |
| Architecture | Local deterministic | Live provider call | Local deterministic |
| Security | Local deterministic | Live provider call | Local deterministic |
| Reliability | Local deterministic | Live provider call | Local deterministic |
| Testing | Local deterministic | Live provider call | Local deterministic |
| Performance | Local deterministic | Live provider call | Local deterministic |
| Resource Governance | Local deterministic | Live provider call | Local deterministic |
| Persistence | Local deterministic | Live provider call | Local deterministic |
| Observability | Local deterministic | Live provider call | Local deterministic |
| API Integration | Local deterministic | Live provider call | Local deterministic |
| Task Ledger | Local deterministic | Live provider call | Local deterministic |
| Privacy | Local deterministic | Live provider call | Local deterministic |
| Documentation | Local deterministic | Live provider call | Local deterministic |
| Integration | Local deterministic | Live provider call | Local deterministic |
| Independent Review | Local deterministic | Live provider call | Local deterministic |
| Implementation Planning | Local deterministic | Live provider call | Local deterministic |

## Zero telemetry and network disclosure

- No analytics, telemetry SDK, tracking pixel, beacon, CDN, remote font, or phone-home code is included.
- The console makes no request on page load. Pressing Run sends an authenticated POST only to the operator-entered self-hosted API URL.
- Offline mode makes zero outbound provider calls.
- Online/hybrid mode can make one POST per role attempt to the selected provider: OpenAI OPENAI_BASE_URL (default https://api.openai.com/v1/responses) or Ollama OLLAMA_BASE_URL (default http://127.0.0.1:11434/api/chat). Retries are bounded by HF_SWARM_MAX_ATTEMPTS.
- Request payloads include role prompt, mission, and supplied context. OpenAI credentials are read from OPENAI_API_KEY and sent only to the configured OpenAI-compatible endpoint. Ollama defaults to loopback; endpoint overrides are operator-controlled.
- The runtime does not persist task data. Persistence is the caller's responsibility.

## Tests

From services/heavenzfire-api:

```sh
node --test test/swarm16-runtime.test.cjs
```

The package-wide npm test runs the existing API suite plus this new runtime test file. The API validation workflow was updated to download the runtime, server, console, and runtime test file. The legacy /v1/swarm/run implementation is not replaced by this separate Swarm16 runtime service.