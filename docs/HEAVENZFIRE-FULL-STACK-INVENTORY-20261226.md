# HeavenzFire Full-Stack Architecture Inventory
**Date:** 2026-12-26  
**Repository:** `HeavenzFire/HeavenzFire`  
**Inventory base:** `main` at `5b0f7e250658026a3934b4de774f626eabfae7fe`  
**Inventory branch:** `docs/heavenzfire-full-stack-inventory-20261226`  
**Scope:** read-only source inspection; this commit adds documentation only.

## Executive finding

HeavenzFire already contains substantial pieces of a local-first assistant stack. The immediate problem is not absence of frameworks; it is **fragmentation and incomplete integration**. There are at least two model-facing gateway surfaces, a separate canonical inference fabric, multiple orchestration paths, a capability authorization package, a prototype hybrid consent gate, and several evidence stores.

Do not introduce LangGraph, LiteLLM, Chroma, Qdrant, or another framework/database until the existing components are reconciled and measured. Reuse is the default; replacement requires a documented gap and comparative test.

## Evidence and status vocabulary

- **SOURCE-OBSERVED:** implementation or contract exists at the inventory base commit.
- **DOCUMENTED-CLAIM:** a README or design document reports a result; this inventory did not rerun it.
- **PARTIAL:** a useful component exists but is not integrated or does not satisfy the full requirement.
- **UNKNOWN:** this inspection did not establish the capability.

This is a repository-source inventory, not a local-machine runtime audit. It does not establish that services are currently running on Zach's machine.

## 1. Identity and permissions

| Capability | Finding | Status |
|---|---|---|
| Local-first identity and owner authority | Independence Layer specification defines root owner, signing, runtime, worker identities, owner-held keys, and endpoint ownership. | SOURCE-OBSERVED specification; implementation PARTIAL |
| Tool capability grants | Capability Independence Layer documents a permissioned tool registry and composed worker authorization gate; unknown tools and incomplete grants fail closed. | SOURCE-OBSERVED contract |
| Revocable owner grants | Hybrid bridge validates active, unexpired, exact-match consent for online dispatch. | SOURCE-OBSERVED policy prototype |
| Secure consent lifecycle | Authenticated grant creation, durable secure persistence, revocation handling, and user-facing approval UI are listed as remaining gates. | PARTIAL |
| OS-level enforcement | CIL explicitly says its decision function is not an OS security boundary; filesystem, process, network, and memory limits must be enforced outside Python. | SOURCE-OBSERVED limitation |

**Assessment:** The policy vocabulary and decision primitives exist. A complete, unified owner identity and permission lifecycle spanning every API, orchestrator, MCP tool, browser action, and local process is not established. Do not describe owner-controlled identity as complete until key custody, grant creation, expiry, revocation, and enforcement are exercised end-to-end.

## 2. Orchestration and execution

| Component | Existing behavior | Status |
|---|---|---|
| HeavenzFire API swarm | Authenticated 16-role prompt fan-out, bounded output, capacity admission, isolated per-role failures, local JSON evidence reports. Workers do not receive shell/filesystem/browser/arbitrary tool execution. | SOURCE-OBSERVED |
| Local 16-role orchestrator | Loopback control service; task snapshots in JSONL; append-and-fsync, lock, torn-final-record recovery; interrupted running tasks are marked failed, not silently replayed. | SOURCE-OBSERVED |
| Task planning | Supports flat role fan-out and a dependency-DAG execution mode, with shared registry claims and approval evidence checks. | SOURCE-OBSERVED; verify each path separately |
| Delegation | Sixteen named roles are prompts/tasks, not sixteen independent model instances. The documented default cap is four concurrent role calls. | SOURCE-OBSERVED limitation |
| Durable execution | Local task ledger and recovery behavior are implemented in the local orchestrator. | SOURCE-OBSERVED |
| Independent verification | Some task completion paths require shared-registry acceptance; the wider architecture calls for separate verification. | PARTIAL; no universal independent verifier demonstrated |
| Tool execution | Local orchestrator explicitly exposes no shell, filesystem, browser, or arbitrary tool execution to workers. | SOURCE-OBSERVED limitation |

**Assessment:** The existing orchestrator is a better starting point than adding LangGraph immediately. First normalize the task contract, state machine, worker identity, permission check, execution receipt, verifier result, and recovery semantics across the API swarm, LocalOrchestrator, TeamBridge, PeerLink, and other dispatchers.

## 3. Model gateway and inference

| Component | Existing behavior | Status |
|---|---|---|
| Unified Inference Fabric | Declared canonical local inference API at `127.0.0.1:11820/v1`; Ollama and llama.cpp are backends. | SOURCE-OBSERVED contract |
| Compatibility facade | `127.0.0.1:11800/v1` forwards legacy OpenAI-compatible clients to the fabric. | SOURCE-OBSERVED contract |
| Ollama | Local adapter/backend; explicit model routing and bounded context are documented. | SOURCE-OBSERVED |
| llama.cpp | Local OpenAI-compatible backend and adapter. | SOURCE-OBSERVED |
| Provider-neutral model registry | Fabric README reports 11 registry entries, but explicitly says registry presence does not prove every model has passed generation tests. | DOCUMENTED-CLAIM / limitation |
| HeavenzFire API | Separate authenticated service at documented port 18796; supports Ollama and several optional hosted provider adapters, including OpenAI, Anthropic, Gemini, Mistral, Qwen, Groq, OpenRouter, and custom endpoints. | SOURCE-OBSERVED |
| Remote provider policy | API can make hosted calls when configured; strict-local checks exist in code paths, while a separate hybrid policy prototype specifies consent/allowlisting. | PARTIAL; integration must be audited |
| Silent fallback | Inference Fabric documents explicit provider/model selection and no automatic cross-provider failover. | SOURCE-OBSERVED |

**Architecture conflict to resolve:** The API service at port 18796 and the Inference Fabric at 11820 are separate model-facing surfaces. The repository describes 11820 as the canonical inference API, but other clients use the API service directly. Define one canonical internal model-gateway contract and make every client route through it, or document a deliberate separation of responsibilities. Do not add LiteLLM until this is resolved.

**Zero-telemetry boundary:** Loopback binding and local inference reduce remote prompt exposure; they do not prove zero telemetry across the OS, browser, provider libraries, or optional hosted adapters. Local-only must be enforced at the adapter and host-egress layers, not merely selected in a UI.

## 4. Knowledge, retrieval, and memory

| Capability | Finding | Status |
|---|---|---|
| Bounded text ingestion | CIL documents bounded UTF-8 normalization and SHA-256 content identity. | SOURCE-OBSERVED |
| Source provenance | Sovereignty design requires source path, page/line or heading, original file hash, and chunk identity. | SPECIFICATION |
| Full-text search | Existing sovereignty plan recommends full-text search before semantic indexing. | SPECIFICATION; current unified implementation UNKNOWN |
| Embeddings/vector store | Local embedding and Chroma are proposed in documentation; this inventory did not establish one canonical, integrated vector service. | UNKNOWN / candidate |
| PDF/OCR/browser ingestion | CIL identifies PDF/OCR/browser adapters as follow-on work. | PARTIAL / missing integration |
| Permission-aware retrieval | Required by architecture, but a complete end-to-end retrieval authorization path was not established. | UNKNOWN |

**Assessment:** Do not start by deploying Qdrant or Chroma. First establish the canonical document record, parser boundary, source hash, chunk metadata, access labels, deletion/retention semantics, and full-text baseline. Then benchmark a local vector store against that baseline using a fixed evaluation set.

## 5. Evidence, verification, and durable records

- CIL documents an append-only JSONL SHA-256 hash-chain ledger with verification.
- LocalOrchestrator documents append-and-fsync task snapshots and torn-final-record recovery.
- Sovereign wiring documents the `heavenzfire.event.v1` event envelope and a chained local event ledger.
- The Independence Layer specifies owner-signed policy, evidence, export, and recovery records.
- Existing archive-attestation documentation distinguishes integrity hashes from authorship and trusted time; trusted timestamp and broader key-custody limitations remain.

**Assessment:** Multiple ledgers are useful but create a schema and authority problem. Define one canonical event envelope and versioned evidence references, then use adapters for subsystem-specific records. A hash chain detects alteration relative to a trusted checkpoint; it does not prove that an event is true or who authored it. A model-generated critique is not independent verification.

## 6. Security and egress

- Local inference endpoints are intended to bind to loopback.
- Hybrid bridge prototype requires exact HTTPS host allowlisting, an active unexpired consent grant, matching subject/provider/action/purpose/data classes, and an audit callback before dispatch.
- Provider errors do not silently switch providers in the documented fabric.
- The bridge prototype is explicitly **not wired into the live inference gateway** and is not a firewall or sandbox.
- Data-class labels are caller declarations; payload inspection/redaction is not provided by that policy module.
- Secure consent storage, authenticated grant creation, revocation UI, adapter review, host firewall enforcement, and live traffic verification remain gates.

**Critical gap:** A policy helper is not a security boundary unless every dispatch path is forced through it and the operating system enforces the resulting network/process/filesystem restrictions.

## 7. Test and CI evidence at inventory time

The current `main` commit is `5b0f7e250658026a3934b4de774f626eabfae7fe`.

GitHub Actions push-triggered runs returned for that exact SHA:
- 5 completed runs, all with conclusion `success`.
- Workflows: Dots bounded autonomous service arms; Unified Field task inbox; OASIS bridge tests; Unified Field dashboard and local worker checks; CodeQL Security Analysis.
- Pull-request-triggered runs returned: 0.
- Combined commit status endpoint returned no status entries.

The repository READMEs also record prior component-level checks (including Inference Fabric, PeerLink/orchestrator, TeamBridge, and local worker tests). Those counts are **documented in source**, not independently rerun as part of this inventory. A green workflow conclusion is not a substitute for inspecting each job's test count or proving a live local deployment.

## 8. Recommended consolidation sequence

1. **Canonical service map:** inventory every listener, port, process owner, API contract, caller, and data flow. Resolve the 18796 vs 11820 gateway split.
2. **Identity and authorization integration:** one owner trust root; separate runtime/worker identities; capability manifests; expiring grants; revocation; approval evidence; deny-by-default dispatch. Preserve existing CIL and bridge policy primitives where sound.
3. **Canonical task and evidence contracts:** unify task IDs, idempotency, state transitions, worker claims, result receipts, verifier verdicts, and append-only evidence references.
4. **Orchestration integration:** adapt existing LocalOrchestrator/API swarm/TeamBridge paths to the same authorization and evidence contracts. Benchmark before adopting LangGraph.
5. **Model gateway integration:** make all inference callers use the canonical fabric contract; keep Ollama/llama.cpp first; optional remote adapters remain disabled unless explicitly granted.
6. **Knowledge foundation:** full-text first, then provenance-preserving chunks and local embeddings/vector retrieval; do not add a second database without benchmark evidence.
7. **Independent verification:** separate verifier identity/process, deterministic checks where possible, retained dissent, exact artifact digests, and owner-only release approval.
8. **End-to-end proof:** offline test, denied-egress test, grant/revoke test, crash/recovery test, multi-client routing test, secret-canary test, retrieval provenance test, and restore drill.

## 9. Framework adoption decisions

| Candidate | Decision now | Reason |
|---|---|---|
| LangGraph | DEFER | Existing orchestrator already has role fan-out, DAG execution, persistence, and recovery. Compare against actual gaps before adding a second workflow engine. |
| LiteLLM | DEFER | Existing gateway/fabric already provide provider adapters. Resolve gateway duplication and audit egress first. |
| Chroma / Qdrant | DEFER | Canonical ingestion/provenance and a measured retrieval baseline are not yet established. |
| Ollama | RETAIN | Existing local backend integration and documented smoke coverage. |
| llama.cpp | RETAIN | Existing local backend integration and OpenAI-compatible adapter. |
| SQLite FTS5 | EVALUATE | Low-dependency full-text baseline before semantic retrieval. |
| MCP | RETAIN WITH CAPABILITY GATES | Existing HeavenzFire MCP direction; every tool must declare and enforce narrow capabilities. |

## 10. Source references

All links below are pinned to the inventory base commit.

- [HeavenzFire API README](https://github.com/HeavenzFire/HeavenzFire/blob/5b0f7e250658026a3934b4de774f626eabfae7fe/services/heavenzfire-api/README.md)
- [HeavenzFire API implementation](https://github.com/HeavenzFire/HeavenzFire/blob/5b0f7e250658026a3934b4de774f626eabfae7fe/services/heavenzfire-api/server.cjs)
- [Unified Inference Fabric README](https://github.com/HeavenzFire/HeavenzFire/blob/5b0f7e250658026a3934b4de774f626eabfae7fe/UnifiedField/InferenceFabric/README.md)
- [Hybrid bridge policy](https://github.com/HeavenzFire/HeavenzFire/blob/5b0f7e250658026a3934b4de774f626eabfae7fe/UnifiedField/InferenceFabric/HYBRID-BRIDGE-POLICY.md)
- [Hybrid bridge policy implementation](https://github.com/HeavenzFire/HeavenzFire/blob/5b0f7e250658026a3934b4de774f626eabfae7fe/UnifiedField/InferenceFabric/hybrid-bridge-policy.cjs)
- [Local orchestrator README](https://github.com/HeavenzFire/HeavenzFire/blob/5b0f7e250658026a3934b4de774f626eabfae7fe/UnifiedField/LocalOrchestrator/README.md)
- [Capability Independence Layer contract](https://github.com/HeavenzFire/HeavenzFire/blob/5b0f7e250658026a3934b4de774f626eabfae7fe/docs/capability-independence-layer.md)
- [Independence Layer architecture and identity specification](https://github.com/HeavenzFire/HeavenzFire/blob/5b0f7e250658026a3934b4de774f626eabfae7fe/docs/independence-layer/README.md)
- [Independence Layer threat model](https://github.com/HeavenzFire/HeavenzFire/blob/5b0f7e250658026a3934b4de774f626eabfae7fe/docs/independence-layer/threat-model.md)
- [Sovereign wiring README](https://github.com/HeavenzFire/HeavenzFire/blob/5b0f7e250658026a3934b4de774f626eabfae7fe/sovereign_wiring/README.md)

## Final status

This inventory identifies substantial reusable components and several integration/security gaps. It does **not** claim that HeavenzFire is a completed Copilot-equivalent, that all local services are currently running, or that zero telemetry has been proven across the host.

No runtime code, credentials, provider settings, or external services were changed by this inventory.
