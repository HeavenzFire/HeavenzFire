# Sovereign Open-Component Consolidation Plan

**Repository:** `HeavenzFire/HeavenzFire`  
**Branch:** `feat/sophia-lilith-lovelace-ability-parity-shell`  
**Governance:** GPT integrates adapters; Muse independently verifies; Zach owns infrastructure and approves privileged changes. **NO merge to main without Zach.**

## 1. What "Frankenstein consolidation" means technically

The shell is a sovereign integration and capability layer, not a magical merger of model weights or a claim that every open-source AI is one model. It composes independently replaceable local models, inference runtimes, retrieval engines, agent/tool frameworks and memory stores behind stable contracts. Models remain separate processes/artifacts with their own licenses, resource profiles, limitations and provenance.

The shell's value is the common authority plane: one identity/session model, one user-controlled capability registry, one local ledger, one retrieval/context contract, one policy/approval gate, one model router and one audit trail. Components contribute strengths through adapters; no component receives ambient authority over the whole system.

**Sovereignty invariant:** local-first; no telemetry; no vendor account required for local operation; no vendor-managed keys; no third-party relay; no advertising; no data extraction; no silent background sync; no forced subscription; no remote code execution. Network use is opt-in and only to Zach-supplied endpoints using Zach-supplied credentials.

## 2. Ability-parity and component map

| Ability | Candidate open component(s) | Contribution | Shell adapter / contract | License and selection note |
|---|---|---|---|---|
| Local model runtime | Ollama; llama.cpp | Model lifecycle/API; GGUF CPU/GPU inference | `InferenceProvider` → `ProviderRouter`; OpenAI-compatible and Ollama-native protocol adapters | Ollama MIT; llama.cpp MIT. Pin versions and retain notices. |
| Higher-throughput serving (optional owned server) | vLLM | Batched GPU inference and serving | Same `InferenceProvider`; optional deployment profile, never a required cloud dependency | Apache-2.0; hardware/server footprint makes it optional, not default laptop path. |
| Open-weight model families | Qwen, Mistral, Gemma, Llama-family and other locally runnable weights | Reasoning, coding, vision, embedding or language-specific model capabilities | `ModelManifest` records model ID, hash, quantization, context window, modalities, provenance and license ID | **Weights are not covered by the runtime's code license.** Check each exact model/version license and acceptable-use terms before download/use/redistribution. Gemma and Llama-family terms are not automatically OSI open-source licenses. |
| Retrieval / ingestion | LlamaIndex; Haystack | Document parsing pipelines, indexing, retrieval, citations | `ContextAdapter` + `RetrievalProvider`; return source spans, content hash and provenance | LlamaIndex MIT; Haystack Apache-2.0. Keep parser sandbox and file-size/type limits. |
| Vector search | Qdrant; Chroma; FAISS | Semantic nearest-neighbor retrieval and filtering | `VectorStore` with local endpoint/embedded adapter; namespace by Zach-owned vault | Qdrant/Chroma Apache-2.0; FAISS MIT. Select one initially; avoid duplicate stores without benchmark evidence. |
| Durable structured memory | SQLite; IndexedDB | Local metadata, conversation index, ledger and state | `MemoryStore` + existing hash-chained `LedgerAdapter`; encryption-at-rest strategy owned by host | SQLite public domain; IndexedDB browser platform API. Ledger hash chain is tamper-evident, not encryption. |
| Agent orchestration | LangGraph; Haystack pipelines | Explicit graph/state transitions, retries, checkpoints | `AgentRuntime` with bounded node execution, timeouts, budgets and cancellation | LangGraph MIT; Haystack Apache-2.0. Graph state is data, never ambient permission. |
| Coding assistance | Aider; Continue | Repo context, patch proposal, test orchestration patterns | `RepoToolAdapter` produces diff-only proposals; user approval before writes/commands | Aider Apache-2.0; Continue Apache-2.0 (verify exact repository modules/version before adoption). No unattended shell access. |
| Tool interoperability | MCP-compatible servers and local JSON-RPC tools | Standardized tool discovery and invocation | `ToolRegistry` + schema validation + capability allowlist + approval hash | MCP protocol does not grant trust. Audit each server's own license, dependencies, network behavior and permissions. |
| Speech (optional) | whisper.cpp; Piper | Local speech recognition and text-to-speech | `SpeechProvider` with explicit mic activation and voice selection | whisper.cpp MIT; Piper licensing varies by repository/model/voice; audit voices and model assets individually. Voice is not required for parity. |
| Verification / evaluation | pytest; Node test runner; deterministic fixtures; model eval harnesses | Reproducible tests, regression/evidence capture | `VerificationAdapter` requires executable evidence, environment, versions and artifact hashes | Tool licenses tracked in SBOM. LLM self-review is advisory, not proof. |

### Adapter boundaries (non-negotiable)

- `InferenceProvider`: prompt/messages in, typed deltas/results out; no tools, files, network or ledger authority.
- `EmbeddingProvider`: text in, vector + model provenance out; no retrieval writes outside the selected store adapter.
- `RetrievalProvider`: query in, ranked source spans + citations out; no silent source mutation.
- `MemoryStore`: explicit read/write scopes; ledger append remains the canonical audit event path.
- `AgentRuntime`: orchestrates declared capabilities only; no dynamic package install, arbitrary shell or unrestricted browser access.
- `ToolAdapter`: JSON-schema validated proposal; explicit user approval bound to proposal hash; least-privilege execution.
- `VerificationAdapter`: deterministic checks and signed/hashed evidence; cannot approve its own implementation or bypass Zach's gate.
- `ModelManifest`: exact artifact digest, source, license, usage restrictions, quantization, context length, modality, resource requirements and security scan status.

## 3. Explicit exclusions and rationale

| Excluded | Reason |
|---|---|
| Proprietary hosted model as default or mandatory dependency | Breaks local-first sovereignty and can impose vendor retention, pricing and policy changes. A Zach-configured endpoint remains an optional explicit fallback only. |
| Vendor-owned telemetry, analytics, crash reporting, product-behavior collection | Violates zero-telemetry and data-minimization requirements. |
| Ads, data brokerage, model-training on user data, automatic uploads | Extractive business/data practices are incompatible with HeavenzFire constraints. |
| SaaS-only memory, vector database or agent control plane | Creates a cloud dependency and external custody of private context. |
| Open WebUI as a bundled dependency by default | Its current project-specific license/branding terms require separate legal review; a minimal first-party side panel avoids importing a separate UI and its operational surface. It may be evaluated as an optional external tool, not copied into the extension. |
| Source-available or "fair-code" components presented as OSI open source | License ambiguity and use restrictions conflict with a clean, auditable open-source base. |
| Components requiring mandatory accounts, license activation, phone-home, remote feature flags or update beacons | Breaks offline operation and privacy. |
| Unreviewed agent swarms with unrestricted shell/browser/filesystem/network permissions | Unbounded authority, prompt-injection exposure and difficult rollback. Use bounded workers and capability tokens. |
| Unpinned model weights or packages with unknown provenance/license | Supply-chain, redistribution and usage-policy risk. |
| Model-generated code executed directly | Model output is untrusted data; all code changes go through patch review, tests and Zach approval. |

## 4. License and supply-chain policy

1. Code license, model-weight license, dataset license, tokenizer license, voice license and dependency license are separate review objects.
2. No "open weights" label is treated as proof of OSI-approved open source or unrestricted commercial use.
3. Pin repository commit/tag, package version, model artifact SHA-256 and download source. Keep upstream LICENSE, NOTICE, model card and acceptable-use policy.
4. Generate an SPDX or CycloneDX SBOM for every packaged build; record direct/transitive dependencies and license expressions.
5. Reject AGPL/network-copyleft, custom branding clauses, noncommercial restrictions, field-of-use restrictions, or source-available licenses from the default bundled core until Zach explicitly approves the legal and distribution consequences. This is a conservative product policy, not a claim that such licenses are invalid.
6. Re-scan licenses and vulnerabilities on every dependency/model update. No automatic unreviewed updates.
7. Model artifacts stay in Zach-controlled local storage. The extension references a model through the local inference API; it does not upload model files or prompts to upstream maintainers.

## 5. Consolidated runtime architecture

```text
Chrome MV3 Side Panel (Sophia | Lucifer)
  ├─ Chat / persona / capability and approval UI
  ├─ Context picker / provenance viewer
  └─ typed request envelopes
           ⇅
MV3 Service Worker — authority and policy boundary
  ├─ protocol + session + capability checks
  ├─ ProviderRouter ── Ollama (default loopback)
  │                    ├─ optional llama.cpp endpoint
  │                    ├─ optional vLLM on Zach-owned hardware
  │                    └─ Zach-configured HTTPS endpoint (explicit only)
  ├─ AgentRuntime (bounded graph; no ambient tools)
  ├─ ToolRegistry (proposal → approval → execution)
  ├─ RetrievalProvider
  │    ├─ local parser / chunker
  │    ├─ embedding provider
  │    └─ Qdrant OR Chroma OR FAISS adapter
  ├─ MemoryStore (IndexedDB now; SQLite/native host later)
  └─ VerificationAdapter
           ⇅
Local vault + hash-chained ledger + model/artifact manifests
```

The extension remains a thin client. Heavy inference, indexing and filesystem access belong in a Zach-owned local service/native host, not privileged content scripts. No external service is required for the default route.

## 6. Rollout stages

1. **Contract first:** freeze adapter interfaces and capability IDs; add contract tests.
2. **Local inference:** Ollama remains first provider; add llama.cpp-compatible adapter only after API contract tests.
3. **Memory and retrieval:** preserve v0.1 ledger; add a local retrieval adapter and one selected local vector store after benchmark and license review.
4. **Agent runtime:** add a bounded graph runner; every node has declared inputs, outputs, permissions, deadline, budget and cancellation.
5. **Tools:** MCP/local tools pass through ToolRegistry; require approval for side effects.
6. **Voice:** optional local STT/TTS adapters; mic activation always user initiated.
7. **Packaging:** SBOM, notices, model manifest, reproducible build and offline install test.
8. **Scale:** only add a component when a benchmark or capability gap justifies its operational cost. "Every open-source AI" is an extensible catalog, not a requirement to bundle every project.

## 7. Muse verification checklist

- [ ] Confirm the Muse v0.1 MV3 scaffold is preserved and adapters mount behind its existing worker.
- [ ] Verify all adapter contracts reject unknown fields/capabilities and enforce payload limits.
- [ ] Confirm no default network destinations beyond loopback Ollama; zero telemetry in network trace.
- [ ] Confirm remote endpoint requires Zach's explicit configuration, HTTPS, exact optional host permission and session-only key.
- [ ] Verify model, embedding and vector-store artifacts are local and have SHA-256 + license metadata.
- [ ] Verify runtime code license and model-weight license are separately recorded.
- [ ] Verify retrieval returns source spans and provenance; no silent memory writes.
- [ ] Verify agent graph nodes have bounded time, budget, permissions and cancellation.
- [ ] Verify tool execution requires side-panel approval tied to exact proposal hash.
- [ ] Verify no agent has unrestricted shell, filesystem, browser or network authority.
- [ ] Verify no telemetry, analytics, crash reporter, CDN font, remote executable code or vendor phone-home.
- [ ] Verify SBOM, notices, pinned versions and model manifests are included.
- [ ] Verify excluded license classes and custom terms fail the default dependency gate.
- [ ] Measure local inference, retrieval latency, memory, idle CPU and offline startup.
- [ ] Record actual command output, test environment, commit SHA and artifact hashes; no verbal-only PASS.
- [ ] Confirm Zach's approval gate remains explicit and branch-only.

## 8. Governance and evidence

- Repository: `HeavenzFire/HeavenzFire`
- Branch: `feat/sophia-lilith-lovelace-ability-parity-shell`
- GPT: integrate and combine infrastructure.
- Muse: independently verify behavior, security, licenses and test evidence.
- Zach: owns the infrastructure, credentials, endpoints and final approval.
- **NO merge to main without Zach.**
- No outbound contact, sending, spending, deployment or merge is authorized by this document.
