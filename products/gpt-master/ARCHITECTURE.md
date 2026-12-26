# GPT Master Architecture

## System topology

```text
Chrome MV3 side panel
  |  explicit user action; narrow loopback host permission
  v
Local gateway: 127.0.0.1:11800
  |-- provider registry and capability discovery
  |-- request validation, auth, policy, resource accounting
  |-- Ollama adapter: 127.0.0.1:11434 (candidate)
  |-- llama.cpp adapter: configured loopback endpoint (candidate)
  |-- optional remote adapters (disabled until explicitly configured)
  |
  +--> local orchestrator
         |-- durable task queue
         |-- worker lease registry
         |-- approval gate
         |-- hash-chained evidence
         +-- reconnect/reconciliation

Local encrypted storage
  |-- conversation records
  |-- task state and checkpoints
  |-- user memory and retention policy
  +-- export and recovery manifests
```

Port 11800 is the only supported caller-facing inference endpoint. Backend ports are private implementation details. Do not expose backend listeners to LAN/WAN clients.

## Existing source observations

- `UnifiedField/QuantumLab/heavenzfire-ai-gateway.cjs` currently binds to loopback port 11800 and selects one backend through `HEAVENZFIRE_AI_BACKEND`. It supports Ollama or an OpenAI-compatible backend; its current source does not establish multi-provider discovery or authenticated caller identity.
- `UnifiedField/InferenceFabric/heavenzfire-inference-fabric.cjs` discovers Ollama and llama.cpp model inventories on loopback and provides a multi-provider facade on port 11820. Existing documentation conflicts about which port is canonical.
- `UnifiedField/LocalOrchestrator/orchestrator.cjs` defaults to port 18797, calls local model runtimes, includes task approval and worker-lease integrations, and currently has multiple provider concepts. It must be routed through 11800 rather than bypassing the gateway.
- `UnifiedField/LocalOrchestrator/worker-lease-registry.cjs` implements a local append-only hash-chained event log and worker leases. Its source comment explicitly limits it to processes sharing one filesystem; it is not a distributed database.
- `UnifiedField/LocalOrchestrator/task-ledger.cjs` is append-only JSONL with locking and fsync, but the inspected implementation is not itself hash-chained. Do not describe it as a cryptographic ledger.
- `UnifiedField/BrowserBridge/manifest.json` is an existing DevTools-oriented MV3 extension. Its host permissions do not currently include port 11800. The new GPT Master package must have its own minimal manifest rather than silently broadening the existing bridge.
- `UnifiedField/BrowserPlatform/server.cjs` uses Playwright, exact-origin allowlists, loopback binding in local mode, bounded sessions, and navigation validation. It is a browser automation service, not the inference gateway.

## Extension boundaries

- MV3 side panel owns presentation and user interaction.
- Extension service worker owns gateway requests and short-lived coordination.
- No content script runs by default.
- Use `activeTab` and explicit user gestures for optional page context.
- Do not request `<all_urls>`, cookies, history, webRequest, debugger, or broad tab access for the MVP.
- Optional site access must be requested at the moment a user enables a specific site-scoped capability.
- Never put provider API keys or durable gateway secrets in source, manifest, page DOM, or extension local storage.

## Gateway contract

Initial required routes:

- `GET /health` — service identity, version, policy mode, no secrets.
- `GET /v1/models` — available model IDs and declared capabilities.
- `POST /v1/chat/completions` — validated request, streaming and non-streaming response.
- `GET /v1/providers` — provider status and capability inventory, without credentials.
- `GET /v1/limits` — hardware/resource availability and provider constraints, clearly distinguished.
- `GET /v1/tasks` and task mutation routes — task state through the orchestrator, not arbitrary execution.

All mutating routes require authenticated local caller identity, schema validation, replay protection where relevant, rate/resource safety controls, and an auditable policy decision. No endpoint may offer a quota-bypass operation.

## Provider adapter contract

Each adapter reports:
- provider ID and version;
- local/remote classification;
- model IDs and capability declarations;
- streaming, tool-call, vision, embedding, and structured-output support only when tested;
- health and error states;
- request and resource measurements;
- data handling/retention metadata for remote providers.

The router chooses only among enabled and policy-eligible adapters. Local-only tasks must fail closed if no local model is available.

## Resource policy

No arbitrary generation count cap is imposed by GPT Master. The platform still enforces transparent physical and operational safety boundaries: available memory, disk space, GPU/CPU capacity, maximum request size, timeouts, concurrency, and provider terms. Limits must be visible, configurable, and never represented as a vendor quota if they are local resource protections.

## Sync and offline behavior

- Local state is authoritative while offline.
- Sync uses stable task/event IDs, idempotent replay, per-device identity, causal parent references, and conflict records.
- Reconnect never silently overwrites a newer state.
- Conflicts are surfaced for owner resolution; uncertain records are retained.
- No cloud synchronization is enabled by default.
