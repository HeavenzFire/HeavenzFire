# Unified Inference Gateway 11800 — Branch Implementation Packet

**Owner / attribution:** Zachary Dakota Hulse a.k.a. HeavenzFire  
**Worker:** 2/6 — Inference Engines Overhaul  
**Branch:** `feat/unified-inference-gateway-11800-20261222`  
**Base:** `main` at `0a1ee63d6ff8b576988f47e8810d02dcd4084f06`  
**Decision:** `0 ABSTAIN` on live-engine inventory and deployment until the read-only host probe and independent runtime tests are run.

## 1. Scope and non-negotiable boundaries

The desired caller-facing inference surface is **only** `http://127.0.0.1:11800`. All model clients, orchestrators, workers, dashboards, and local agents must use that gateway. Ollama, llama.cpp, and any additional discovered engines are private backend adapters. A backend is not a supported caller-facing route merely because it has a listening port.

This packet is a branch-side implementation specification, not a claim that the host has been changed. It does not install, download, start, stop, restart, reconfigure, or delete anything. It makes no outbound engine requests beyond the bounded local GETs described below. No credentials or environment-variable values are collected.

## 2. Repository evidence — verified versus unknown

Repository inspected read-only at base commit `0a1ee63d6ff8b576988f47e8810d02dcd4084f06`.

| Finding | Evidence | Classification |
|---|---|---|
| Main branch HEAD | GitHub branch metadata | VERIFIED |
| Existing 11800 gateway | `UnifiedField/QuantumLab/heavenzfire-ai-gateway.cjs`; single selected backend via `HEAVENZFIRE_AI_BACKEND` | VERIFIED |
| Existing llama.cpp default URL | Gateway source defaults to `127.0.0.1:11801` | VERIFIED as configuration, not live service |
| Existing Ollama URL | Gateway source defaults to `127.0.0.1:11434` | VERIFIED as configuration, not live service |
| Existing 11820 fabric | `UnifiedField/InferenceFabric/heavenzfire-inference-fabric.cjs`; discovers Ollama and llama.cpp inventories and exposes chat/model routes | VERIFIED |
| Existing 11820 facade conflict | `UnifiedField/InferenceFabric/README.md` calls 11820 canonical and 11800 a compatibility facade; QuantumLab gateway source independently implements a single-provider gateway | VERIFIED repository inconsistency |
| Existing discovery primitives | `capability_independence/runtime.py` probes explicit loopback endpoints and inventories Ollama + llama.cpp model IDs | VERIFIED |
| Existing capability router | `capability_independence/models.py` selects available backends by declared capabilities, stable name tie-break | VERIFIED |
| Live engine health / binaries / models / bound ports | No host shell or local-network probe was available in this chat | UNKNOWN |
| vLLM, LM Studio, LocalAI, text-generation-webui, MLX, ONNX Runtime GenAI | No live or repository-backed evidence sufficient to classify as installed | UNKNOWN; do not route |

Important: repository docs describe historical successful tests and host snapshots. Those historical statements are not current health evidence.

## 3. Read-only discovery probe — must run first on the target host

### 3.1 Probe rules

- Read-only only: no process launch, package manager, file write, model load, generation request, service restart, config edit, or download.
- Loopback HTTP only; no proxy; no redirects; bounded connect/read timeout (maximum 3 seconds per GET) and response cap (64 KiB).
- Never read or print secret-bearing environment variables, command-line arguments, credential files, or authorization headers.
- Record timestamp, hostname alias (optional/non-identifying), OS/runtime versions, command availability, process executable names/PIDs, listening ports, endpoint URL/path, HTTP status, response schema summary, latency, and evidence hash.
- Do not infer that a process is an inference engine from a port number alone.
- Do not use POST endpoints during discovery. A GET inventory proves inventory visibility, not generation quality or every capability.

### 3.2 Windows PowerShell inventory

Run from the repository root in a normal user session:

```powershell
$ErrorActionPreference = 'Continue'
$names = @(
  'ollama','llama-server','llama-cli','vllm','lms','lmstudio',
  'local-ai','text-generation-webui','python','python3','node'
)
$commands = foreach ($name in $names) {
  $c = Get-Command $name -ErrorAction SilentlyContinue
  [pscustomobject]@{
    name = $name
    found = [bool]$c
    source = if ($c) { $c.Source } else { $null }
    commandType = if ($c) { [string]$c.CommandType } else { $null }
  }
}
$processes = Get-CimInstance Win32_Process |
  Where-Object { $_.Name -match 'ollama|llama|vllm|lm.?studio|local.?ai|text-generation|python' } |
  Select-Object ProcessId, ParentProcessId, Name, ExecutablePath
$listeners = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object { $_.LocalAddress -in @('127.0.0.1','::1','0.0.0.0','::') } |
  Sort-Object LocalPort |
  Select-Object LocalAddress, LocalPort, OwningProcess
[pscustomobject]@{ commands=$commands; processes=$processes; listeners=$listeners } |
  ConvertTo-Json -Depth 6
```

Review executable paths and process names only; do not capture full command lines because they can contain secrets. A listener bound to `0.0.0.0` or `::` is a security finding, not permission to contact it.

### 3.3 Bounded local GET inventory

Probe only these already-documented loopback candidates and only GET:

| Candidate | GET paths | What a positive response establishes |
|---|---|---|
| Ollama | `http://127.0.0.1:11434/api/version`, `/api/tags`, `/api/ps` | API identity/version, installed model inventory, currently loaded model snapshot |
| llama.cpp | `http://127.0.0.1:11801/health`, `/v1/models` | health response if implemented, OpenAI-compatible model inventory |
| Gateway | `http://127.0.0.1:11800/health`, `/v1/models` | current gateway identity, visible model surface |
| Fabric | `http://127.0.0.1:11820/health`, `/api/providers`, `/v1/models` | existing fabric/provider health and inventory |

Probe additional endpoints only when discovered from local config/source and confirmed to be HTTP loopback. Do not scan arbitrary port ranges. Do not probe public IPs, DNS names, tailnet peers, or cloud providers.

### 3.4 Probe result schema

Each endpoint record should have:
- `engine_id`, `configured_url`, `observed_url`, `probe_path`;
- `reachable`, `http_status`, `latency_ms`, `error_class`;
- `engine_version` only when explicitly returned;
- `models[]` only from the engine's actual inventory response;
- `capabilities` with value, evidence source, and confidence (`observed`, `declared`, or `unknown`);
- `checked_at`, `probe_version`, and SHA-256 of canonical redacted evidence.

A failed endpoint is retained as unavailable evidence; it is not silently omitted. A malformed, redirected, oversized, or non-JSON response is not healthy. Model inventory does not prove model loadability or inference success.

## 4. Target architecture

```text
All callers / workers / dashboards / orchestrators
                      |
                      v
           127.0.0.1:11800 ONLY
       OpenAI-compatible gateway surface
                      |
         +------------+-------------+
         |            |             |
      Discovery    Capability    Circuit-breaker
      registry      router          registry
         |            |             |
         +------------+-------------+
                      |
               backend adapters
          +-----------+-----------+
          |           |           |
        Ollama     llama.cpp   other engine
       :11434       :11801     only if probed
```

### 4.1 Canonical door and migration

- Make the existing 11800 listener the one authoritative caller API.
- Absorb the provider inventory, model registry, and routing behavior currently implemented in the 11820 fabric into the 11800 gateway, reusing rather than duplicating the existing `capability_independence` discovery/routing primitives where practical.
- 11820 becomes an internal implementation detail during migration, then is disabled or bound to a private non-caller interface only after all callers have been moved and a separate approved deployment window exists. Do not stop or rebind it in this branch task.
- Audit all repository call sites for direct references to 11434, 11801, and 11820. Convert caller-facing configuration to 11800. Backend adapters alone may retain direct engine URLs.
- A gateway cannot prevent a local process from connecting directly to a backend by itself. Enforcing “no bypass” requires host firewall/ACL policy and caller configuration. Those are deployment changes and remain blocked pending explicit approval and host-side verification.
- Bind the gateway to `127.0.0.1` by default. No LAN/public bind. No cloud fallback. No credential forwarding to an unconfigured service.

### 4.2 OpenAI-compatible contract

Initial required routes:
- `GET /health`: gateway process status plus per-engine state; return 200 when gateway is serving even if all engines are down, with `degraded: true`; return 503 only when gateway itself cannot serve.
- `GET /v1/models`: union of currently discovered and eligible model IDs, including provider/model provenance and capability metadata in a namespaced extension.
- `POST /v1/chat/completions`: capability-aware model selection, optional explicit model/provider pin, bounded request body, deterministic fallback only to an eligible backend, OpenAI response envelope.
- `GET /api/engines`: read-only engine state, model inventory, capabilities and breaker state (no secrets).
- `GET /api/capabilities`: normalized capability registry and evidence provenance.

Explicitly reject unsupported operations with typed `unsupported_capability` / `no_capable_engine` errors. Never return a fabricated model list or empty success response for an unavailable provider.

Streaming, embeddings, legacy Ollama endpoints, tools, and JSON mode are adapter-specific capabilities. Advertise them only when observed from a live capability probe or supported by a documented engine contract plus an explicit successful contract test. Do not advertise vision or function-calling based solely on the engine family name.

### 4.3 Capability model and deterministic routing

Normalized request constraints:
- operation: `chat`, `completion`, `embeddings`, `vision`;
- required features: `streaming`, `tools`, `json_mode`;
- requested model (optional), minimum context window (optional), input modalities;
- locality requirement (always local by default), timeout and output token budget.

Each backend/model record contains:
- stable backend ID, model ID, adapter protocol, base URL;
- capabilities with evidence/provenance and last-verified time;
- context limit only when observed or explicitly configured with provenance;
- concurrency/resource budget and model residency estimate if measured;
- health state, breaker state, and deterministic priority.

Selection order:
1. Filter to live, locally allowed backends with the requested model (if pinned).
2. Filter to candidates satisfying every required capability and context constraint.
3. Exclude open breakers, overloaded backends, and candidates without fresh health evidence.
4. Sort by explicit configured priority, then stable backend ID and model ID. Never use random selection or hidden remote/paid fallback.
5. On a pre-dispatch connection failure, try the next eligible candidate within the retry budget. Once a generation request may have reached an engine, do not replay it to another engine unless an idempotency contract makes replay safe.
6. If no candidate remains, return deterministic `503 no_capable_engine` with the unmet requirements and redacted per-candidate reasons.

An explicitly pinned model/provider must not silently change model. Fallback is permitted only when the request asks for capability-based selection or explicitly opts into provider fallback.

### 4.4 Circuit breaker contract

Per backend, not global:
- states: `CLOSED`, `OPEN`, `HALF_OPEN`;
- initial threshold: 3 consecutive transport/5xx/timeout failures in a rolling 30-second window;
- open cooldown: 30 seconds; bounded exponential increase capped at 5 minutes;
- half-open: exactly one in-flight health probe; success closes/reset; failure reopens;
- HTTP 4xx caused by caller validation does not count as backend failure;
- health checks use bounded GET and do not load models;
- request timeout is configurable, bounded to 1–300 seconds; concurrency queue is bounded;
- no unbounded retries; default generation retry count is zero after dispatch, with at most one retry for a proven pre-dispatch connection failure;
- overload is explicit and does not poison the breaker unless it is a backend transport failure.

A circuit breaker is process-local unless a shared state store is separately designed and tested. Health state is a snapshot, not a guarantee for the next request.

### 4.5 Author / Verifier / Adversary separation

Keep three distinct modules and test entrypoints:

- **Author:** `router/author` selects candidates, dispatches to adapters, and normalizes responses. It cannot write verifier decisions or change capability evidence.
- **Verifier:** `router/verifier` independently re-probes health, validates response envelope/schema, checks the selected backend actually matches the declared model/capabilities, and emits `+1`, `0`, or `-1` with evidence references. It does not trust the Author's self-reported `provider_done` field as proof.
- **Adversary:** `router/adversary` supplies fault-injection fixtures for dead engines, timeouts, malformed JSON, wrong model IDs, capability mismatch, overload, breaker races, and fallback exhaustion. It cannot edit production registry or author decisions.

Ternary semantics:
- `+1 ALLOW`: independently observed backend and response satisfy the exact request contract.
- `0 ABSTAIN`: missing/stale/ambiguous evidence, unsupported capability evidence, or verifier disagreement.
- `-1 DENY`: reproduced contract violation, unauthorized/non-loopback endpoint, model mismatch, or unsafe fallback.

The Author cannot grade its own output. Unit tests can validate role boundaries and deterministic logic; they do not prove that separate production processes or independent operators exist. High-assurance independence requires separately executed verifier evidence bound to the candidate commit and request digest.

## 5. File-by-file implementation plan

| File | Change |
|---|---|
| `UnifiedField/QuantumLab/heavenzfire-ai-gateway.cjs` | Refactor into canonical 11800 server; preserve loopback bind and OpenAI envelope; remove single-provider environment switch as the routing authority |
| `UnifiedField/QuantumLab/inference-gateway/engine-discovery.cjs` | Read-only bounded local probes, inventory normalization, provenance |
| `UnifiedField/QuantumLab/inference-gateway/capabilities.cjs` | Capability schema, evidence freshness, model/context constraints |
| `UnifiedField/QuantumLab/inference-gateway/router-author.cjs` | Deterministic selection, dispatch, bounded fallback |
| `UnifiedField/QuantumLab/inference-gateway/circuit-breaker.cjs` | Per-engine breaker state machine and bounded health probes |
| `UnifiedField/QuantumLab/inference-gateway/router-verifier.cjs` | Independent health/response/capability verification and ternary result |
| `UnifiedField/QuantumLab/inference-gateway/router-adversary.cjs` | Fault fixtures and adversarial test scenarios; no production mutation |
| `UnifiedField/QuantumLab/heavenzfire-ai-gateway.test.cjs` | Gateway HTTP contract, routing, breaker, ternary, and fault-injection tests |
| `UnifiedField/InferenceFabric/README.md` | Update authority statement only after migration implementation and tests exist; document 11820 transition |
| `UnifiedField/LocalOrchestrator/orchestrator.cjs` + config/tests | Route all inference calls through 11800; preserve approval and task-verification boundaries |
| `UnifiedField/QuantumLab/UNIFIED_RUNTIME_ARCHITECTURE.md` | Replace stale 11800/11820 dual-door description after measured migration |
| `docs/independence-layer/acceptance-tests.md` | Add cross-engine gateway and no-bypass acceptance gates |

Do not delete the 11820 code or data. Migration is additive and reversible until a separate approved cleanup.

## 6. Required tests and acceptance evidence

All tests use injected local fakes unless a live local engine is explicitly available. A fake pass proves the tested contract only; it is never reported as live engine health.

| Suite | Required cases | Pass evidence |
|---|---|---|
| Read-only discovery | loopback allowlist; GET-only; redirects rejected; timeout; malformed/oversized JSON; no writes/process launch; unavailable engine retained | probe JSON + filesystem/process before/after comparison |
| Engine adapters | Ollama tags/chat mapping; llama.cpp models/chat mapping; unknown engine excluded; protocol errors surfaced | adapter contract test |
| Capability routing | chat/completion/embeddings/vision; stream/tools/JSON; context limit; model pin; no capable engine | deterministic route fixtures |
| Fallback | primary down before dispatch; primary 5xx; ambiguous timeout after dispatch; no fallback on pinned model unless opted in | ordered attempt log and expected final response |
| Circuit breaker | CLOSED→OPEN at threshold; OPEN rejects; cooldown→HALF_OPEN; one probe only; success closes; failure reopens; 4xx does not trip | deterministic clock/state tests |
| Ternary | verifier +1 on matched response; 0 on stale/missing evidence; -1 on mismatch; adversary faults cannot be marked pass | independent evidence record bound to request digest |
| 11800 contract | loopback listener; /health degraded semantics; /v1/models provenance; chat request/response; typed errors; body/time/concurrency bounds | HTTP integration suite |
| No bypass | repository call-site audit; only adapters mention backend ports; deployment firewall/ACL test | static reference scan plus host firewall evidence |
| Regression | existing gateway/fabric/orchestrator suites | exact test runner output |

Suggested runner after code exists:
```powershell
node --check .\UnifiedField\QuantumLab\heavenzfire-ai-gateway.cjs
node --test .\UnifiedField\QuantumLab\heavenzfire-ai-gateway.test.cjs
python -m unittest tests.test_capability_runtime
```

Do not claim pass counts until these commands have actually run on the branch.

## 7. Blockers and risks

1. **Host access blocker:** this chat has repository read/write access but no shell on Zach's Windows host, no local port access, and no process/binary inventory. The required read-only machine probe has not run.
2. **Existing architecture conflict:** 11800 currently has a single-provider gateway implementation; 11820 has the two-provider fabric implementation and is described as canonical in its README. The one-door design requires code migration and call-site audit, not a port rename.
3. **No live engine verification:** Ollama and llama.cpp are repository-configured; current health, binaries, ports, models, and actual capabilities remain unknown.
4. **No other engines verified:** do not add vLLM, LM Studio, LocalAI, text-generation-webui, MLX, ONNX Runtime GenAI, or other adapters absent discovery evidence.
5. **No branch runtime test execution:** GitHub file/branch APIs cannot execute Node/Python test suites or inspect the Windows host. No test pass is claimed.
6. **No-bypass enforcement:** caller configuration and host firewall/ACL controls are required. A gateway process alone cannot prevent another local process from reaching a backend port.
7. **Streaming/tool/vision support:** cannot be advertised until each adapter's actual protocol behavior is tested. Do not infer from product marketing or engine family.
8. **Resource pressure:** existing runtime docs describe serialized inference and constrained memory. Keep concurrency bounded and require resource evidence before parallel model loading.

## 8. Current decision

`0 ABSTAIN` — the repository-side branch packet is prepared. Do not deploy, restart, rebind, disable 11820, change firewall rules, or claim all callers are behind 11800 until:
- the target-host read-only probe is captured;
- the gateway and adapter implementation is completed on this branch;
- tests run with exact output;
- independent verifier checks the exact branch HEAD;
- Zach explicitly approves host-side rollout.

**No live engine, no running gateway, no complete no-bypass guarantee, and no production readiness are claimed by this packet.**
