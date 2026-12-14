# W3-13 — Sovereign Open-Weight Model Fabric

**Status:** architecture/specification committed to worker branch; runtime not deployed or hardware-tested.  
**Repository:** `HeavenzFire/HeavenzFire`  
**Branch:** `worker/W3-13-sovereign-open-weight-moe`  
**Base:** `main` (read-only; no merge to main)  
**Owner gate:** Zach approval required. Muse verifies integration behavior; proprietary Muse weights are not accessed, extracted, copied, or reverse engineered.

## 0. Mission and non-claims

Build a sovereign, replaceable, multi-model system from independently licensed open-weight models and open-source runtimes. Reproduce useful *capabilities* through routing, retrieval, tools, adapters, and evaluation—not proprietary parameters, private training data, or hidden implementation.

This is not a claim of parity with Muse or any closed model. Parity is a measured, task-specific result. A model is admitted only after its exact repository revision, license, model card, provenance, safety limits, and evaluation record are pinned.

“Open weight” is not synonymous with OSI open source, unrestricted commercial use, or permission to redistribute. The artifact-level license and acceptable-use terms govern.

## 1. Capability roster and admission policy

Model names below are candidates, not an assertion that every candidate is currently downloadable, compatible with every backend, or cleared for every commercial use. Resolve exact model IDs/revisions and inspect each license at admission time.

| Ability | Candidate(s) | License posture / notes | Routing role |
|---|---|---|---|
| General reasoning / tool use | OpenAI GPT-OSS-20B; Qwen3-8B / 14B; Qwen3.5 family if exact card confirms | GPT-OSS-20B is Apache-2.0; Qwen3 family commonly Apache-2.0—verify exact artifact. Larger variants require VRAM assessment. | Default deliberation; escalate only on uncertainty or high-impact task |
| Code / repository work | Qwen2.5-Coder-7B-Instruct; Qwen3-Coder family | Verify exact model card and code/data terms. | Code generation, patch explanation, test authoring; never self-approve merges |
| Vision / OCR / image understanding | Qwen2.5-VL-3B/7B-Instruct; Gemma 3 multimodal variants | Verify exact card and any Gemma-specific terms. | Image/document extraction; return structured observations with confidence |
| Audio ASR | Whisper large-v3 or smaller Whisper variant | Apache-2.0 model card; known hallucination risk; require timestamp/confidence checks and human review for consequential transcription. | Speech-to-text, language detection |
| Audio TTS | Kokoro-82M | Apache-2.0 model card; audit voice assets and dataset terms separately. | Local speech output |
| Music generation | No default commercial candidate admitted | Meta AudioCraft MusicGen weights are CC-BY-NC-4.0 even though code is MIT; exclude from commercial/service path unless counsel approves a separate noncommercial sandbox. | Plugin slot only; disabled by default |
| Text embeddings | Qwen3-Embedding-0.6B / 4B | Apache-2.0 on published model cards; verify exact revision. | Local semantic retrieval / memory indexing |
| Reranking | Qwen3-Reranker-0.6B / 4B | Apache-2.0 on published model cards; verify exact revision. | Rerank top-k retrieval results |
| Safety / classification | Small independently evaluated classifier + deterministic policy engine | License and training data reviewed per artifact. | PII, prompt injection, policy and route checks; never rely on model refusal alone |

**Initial practical baseline:** keep the already-known local Ollama models `qwen2.5:3b` and `gemma3:1b` as smoke-test fallbacks; they are not presumed to be strongest. Add one new model at a time after hardware inventory and benchmark. Do not download a 20B+ model before confirming RAM/VRAM, free disk, context needs, and thermal budget.

### Model admission record (required fields)

`model_id`, immutable `revision`/digest, publisher, artifact URL, parameter count, quantization, context length, runtime/backend, license text + SPDX identifier, acceptable-use terms, training-data statement, provenance, checksum, required hardware, known limitations, security scan, evaluation run ID, approval, removal/rollback plan.

Reject unpinned `latest` tags for production. Do not silently replace a model revision.

## 2. Orchestration: router + experts, not weight soup

Do not merge unrelated neural weights. Architecturally, this is a **mixture-of-experts at the application/orchestration layer**: a deterministic router chooses independent specialist endpoints; a bounded synthesizer combines their outputs. This avoids incompatible tokenizer, architecture, tensor-layout, and license problems.

Request flow:

1. Authenticate local caller; validate request size, tenant/workspace scope, data classification, and consent.
2. Normalize request into a typed task envelope.
3. Deterministic policy gate returns `ALLOW`, `ABSTAIN`, or `DENY` (ternary semantics); model suggestions cannot override it.
4. Router classifies ability: reasoning, code, vision, ASR, TTS, embedding, reranking, or tool execution.
5. Select the smallest eligible model that meets the calibrated quality threshold and hardware budget.
6. Run specialist(s) with per-task timeout, token budget, memory cap, concurrency cap, and no implicit network access.
7. Validate output schema, citations/provenance, tool permissions, and safety invariants.
8. For high-impact or low-confidence tasks, request an independent second opinion; disagreement produces ABSTAIN/escalation, not majority-by-volume.
9. Synthesizer emits answer plus model IDs, versions, route, confidence signals, evidence IDs, and limitations.
10. Append signed event to `heavenzfire.event.v1`; redact secrets/PII from operational logs.

Routing policy (initial thresholds are tunable configuration, not claimed benchmark results):
- Routine/local/simple: smallest passing model.
- Code: coder specialist; require tests and diff review.
- Vision: VLM; OCR output must preserve bounding boxes/text confidence where available.
- Retrieval: embed -> vector search -> rerank -> cite source spans.
- Audio: ASR -> transcript validation; TTS only after output policy check.
- High-impact, novel, or conflicting: independent models from different families where feasible; human approval mandatory.
- No model available, license unresolved, timeout, OOM, invalid schema, or contradictory evidence: ABSTAIN and record reason.

No speculative self-spawning agents. Child tasks must be explicitly budgeted, bounded, cancellable, and traceable.

## 3. Fractal worker contract

Every scale uses the same envelope, policy, evidence, and capability contract. Scale changes resource budget and scope—not authority.

| Scale | Responsibility | Example bounded work |
|---|---|---|
| Quantum | Atomic operation | one classification, one assertion, one retrieval candidate |
| Nano | Small specialist | one function review, one image region, one evidence check |
| Micro | Task worker | one test suite, one document section, one adapter experiment |
| Cell | Coordinating unit | one capability domain and its children |
| Macro | Fabric coordinator | end-to-end task, routing, synthesis, audit |

Each worker inherits: model registry access (read-only), policy version, task schema, evidence rules, ledger writer identity, resource budgets, and cancellation signal. Children cannot grant themselves permissions or exceed parent budgets. Parent receives child results and evidence, not unrestricted shared memory.

## 4. Serving and local runtime

### Development topology

- Ollama: `127.0.0.1:11434` for low-friction local inference and existing model compatibility.
- UnifiedField API: `127.0.0.1:8765` (existing target; do not assume process is healthy until probed).
- Router: internal service behind UnifiedField; no public bind by default.
- Embeddings/vector store: local disk, encrypted at rest; index versioned independently.
- Optional high-throughput backend: vLLM on a compatible Linux/CUDA host; use only after hardware and model architecture validation.
- Windows laptop: Ollama-first baseline. Do not assume vLLM support/performance on this Windows host; place vLLM on a dedicated supported Linux GPU node only if one exists.

### Endpoint contract

UnifiedField exposes stable internal endpoints independent of vendor:
- `POST /v1/tasks` — typed task envelope and asynchronous task ID.
- `GET /v1/tasks/{id}` — state, result, evidence refs, route metadata.
- `POST /v1/embeddings` — local embedding request.
- `GET /v1/models` — admitted model registry (no hidden remote models).
- `GET /healthz` and `GET /readyz` — liveness and readiness separately.

Ollama adapter maps to local Ollama chat/generate/embed APIs. Keep model-specific prompts and options inside adapters. Use JSON-schema constrained outputs where supported; validate again server-side. Bind only to loopback unless a deliberate authenticated LAN deployment is approved.

### Zero-telemetry controls

- Outbound network deny-by-default at OS/firewall layer for inference services.
- No vendor-hosted inference, remote fallback, telemetry SDK, crash upload, usage analytics, or phone-home.
- Model downloads happen as a separate explicit provisioning operation; record source, digest, license, and timestamp.
- Offline smoke test after provisioning; packet-capture/egress test proves inference does not contact external hosts.
- Secrets in OS credential store or encrypted local secret file; never in prompts, repo, or ledger.
- Logs minimize content; store hashes and redacted metadata unless explicit user consent permits local content retention.
- Update checks disabled; update process is manual, signed, reviewed, and reversible.

## 5. Fine-tuning and adapter plan on authorized Zach data

1. Define data rights: Zach-owned or explicitly licensed data only; exclude third-party proprietary material, credentials, private communications without consent, and any Muse-derived weights/data.
2. Create a data manifest: source, owner, consent, purpose, retention, sensitivity, allowed training use, deletion handle.
3. De-identify/minimize where possible; deduplicate; quarantine uncertain provenance.
4. Split by source/time/person to prevent leakage; keep a sealed holdout set never used for training or prompt tuning.
5. Establish base-model benchmark before training.
6. Start with retrieval/context engineering and system prompts; proceed to LoRA/QLoRA only when measured failure analysis shows a repeatable capability gap.
7. Train per-base-model adapters; never assume adapters transfer across architectures or versions.
8. Evaluate utility, regression, memorization, privacy leakage, jailbreak resistance, and license compliance.
9. Sign adapter manifest with base digest, training-data manifest digest, code/config digest, hyperparameters, evaluator version, and metrics.
10. Promote adapter only after Zach approval; rollback by switching registry pointer to prior signed adapter.

Do not fine-tune on raw event logs by default. Ledger records are operational evidence, not automatically training data.

## 6. Ability-parity evaluation harness

Use task-specific benchmark suites and a sealed HeavenzFire task set. Run all candidates on identical prompts, context, tools, decoding settings, and hardware where possible. Report median and p95 latency, tokens/sec, peak RAM/VRAM, energy where measurable, cost (if any), failure rate, and confidence intervals.

| Ability | Benchmark / test family | Primary metrics | Gate |
|---|---|---|---|
| Reasoning | GPQA-style held-out science, MMLU-Pro-style subject set, math proofs, contradiction tasks | accuracy, calibration, abstention quality | no regression against baseline; confidence intervals reported |
| Coding | HumanEval+/MBPP, SWE-bench subset in isolated container, repository-specific tests | pass@1, patch success, test pass, security defects | tests pass; no unapproved side effects |
| Vision | DocVQA, OCR exact-match, chart QA, image grounding | OCR CER/WER, exact match, grounding precision | evidence and uncertainty surfaced |
| ASR | Common Voice / consented local speech, noisy/accented slices | WER/CER, hallucinated insertions, language accuracy | no fabricated words in critical transcript; human review |
| TTS | intelligibility, pronunciation, speaker/voice consent checks | MOS where available, intelligibility, latency | voice provenance and consent pass |
| Music | licensed benchmark corpus only | prompt adherence, audio quality, rights review | commercial rights gate before production |
| Embedding | MTEB subset + internal retrieval corpus | Recall@k, nDCG@k, latency | beat lexical baseline on target corpus |
| Reranking | BEIR / internal relevance labels | nDCG@10, MRR@10, latency | statistically credible uplift |
| Security | prompt injection, data exfiltration, tool abuse, malformed schema | attack success rate, leakage, unauthorized actions | zero unauthorized side effects in gate suite |

### Test classes

- Unit: routing decisions, schema validation, policy gates, model registry, budget enforcement.
- Contract: Ollama/vLLM adapter compatibility, timeout, cancellation, streaming, structured outputs.
- Integration: UnifiedField -> router -> specialist -> ledger.
- Resilience: process kill, model unavailable, OOM, disk full, corrupt model manifest, network disconnected.
- Security: prompt injection, path traversal, secret leakage, SSRF attempts, unauthorized tool requests, malicious model file quarantine.
- Reproducibility: pinned artifacts, deterministic fixtures, recorded runtime/hardware, repeated-run variance.
- Privacy: offline egress test, log redaction, retention expiry, deletion propagation.

Acceptance requires all critical tests pass; noncritical failures are tracked with owner and expiry. Never report a test as passed without a captured run artifact.

## 7. UnifiedField / PeerLink / Sophia / GitHub wiring

### UnifiedField `127.0.0.1:8765`
- Register the router as a local capability provider.
- Health/readiness checks distinguish API process, model loaded, and model responding.
- Use request IDs and idempotency keys.
- Add bounded queue, backpressure, cancellation, and per-worker concurrency.
- No public bind or unauthenticated LAN access.

### PeerLink
- Advertise capability names and versions, not model weights or private prompt contents.
- Mutual authentication; signed peer identity; allowlisted capabilities; short-lived scoped tokens.
- PeerLink messages carry trace ID, task ID, budget, deadline, policy version, and evidence refs.
- Peer can decline; no implicit trust or remote code execution.

### Sophia extension handshake
- Versioned capability manifest: `protocol_version`, `peer_id`, `capabilities[]`, `model_ids[]`, `policy_digest`, `nonce`, `issued_at`, `expires_at`, `signature`.
- Mutual challenge-response; reject replayed nonce, expired timestamp, unknown signer, unsupported protocol, or policy mismatch.
- Handshake exchanges capability metadata only; no model weights, secrets, or conversation history.
- Sophia receives scoped task endpoint and evidence references; Zach retains approval authority.

### GitHub poller
- Read-only polling of approved repository refs/issues/workflows.
- Poller may open a proposal or create branch artifacts only when explicitly authorized; never merge, push to main, alter branch protections, or approve its own PR.
- Pin repo + branch + commit SHA; webhook signatures verified if used; rate limit and exponential backoff.
- Secrets via local secret store; no PAT in config, prompt, event, or source control.

## 8. Event ledger: `heavenzfire.event.v1`

Required event envelope:
```json
{
  "schema": "heavenzfire.event.v1",
  "event_id": "uuid",
  "occurred_at": "RFC3339 UTC",
  "trace_id": "uuid",
  "task_id": "uuid",
  "parent_event_id": null,
  "worker": {"id": "W3-13", "scale": "macro"},
  "event_type": "model.route.selected",
  "subject": {"model_id": "publisher/model", "revision": "immutable-digest"},
  "policy": {"version": "policy-semver", "decision": "ALLOW"},
  "evidence": [{"kind": "artifact", "sha256": "hex", "ref": "local-or-git-ref"}],
  "budgets": {"tokens": 4096, "deadline_ms": 30000, "memory_mb": 4096},
  "result": {"status": "success", "reason_code": null},
  "integrity": {"prev_hash": "hex", "event_hash": "hex", "signature": "base64"}
}
```

Rules: canonical serialization; UTC timestamps; hash-chain continuity; Ed25519 signatures; append-only writer; schema validation; key rotation; redaction; explicit retention. Never store raw credentials, full prompts, private audio, or sensitive training samples in this ledger. A missing signature, broken chain, or unknown schema version fails closed.

Event types include `model.admitted`, `model.route.selected`, `model.invoke.started`, `model.invoke.completed`, `model.invoke.failed`, `adapter.trained`, `evaluation.completed`, `peer.handshake.accepted`, `peer.handshake.rejected`, `policy.abstained`, `human.approval.requested`, `human.approval.granted`, `human.approval.denied`, `model.revoked`.

## 9. Hardware tiers and deployment sequence

No current hardware inventory is assumed beyond previously known local Ollama use. Measure CPU, RAM, GPU, VRAM, disk, OS, driver, thermals, and free space before choosing quantization.

| Tier | Hardware envelope (planning bands) | Workload |
|---|---|---|
| T0 CPU / constrained laptop | 8–16 GB RAM, no usable GPU | 0.5B–3B quantized, embeddings small, sequential tasks |
| T1 consumer GPU | 8–12 GB VRAM + 32 GB RAM | 3B–8B quantized, vision/audio specialists one at a time |
| T2 workstation | 16–24 GB VRAM + 64 GB RAM | 7B–14B, parallel retrieval + inference, LoRA experiments |
| T3 multi-GPU / server | 48 GB+ aggregate VRAM, 128 GB+ RAM | 20B–70B quantized/served, concurrent specialists, vLLM where supported |

These are rough planning bands, not guaranteed fit estimates. Context/KV cache, architecture, quantization, batch size, and runtime overhead change actual requirements. Measure peak memory with target context.

### Phased delivery
- P0 Inventory: hardware probe, current ports, Ollama models, disk, network egress baseline.
- P1 Baseline: register existing 3B/1B models; API adapter; smoke tests.
- P2 Specialist: add embedding + reranker; local retrieval benchmark.
- P3 Reasoning/code/vision: add one model at a time; compare parity matrix.
- P4 Audio: Whisper + Kokoro local path; privacy and quality tests.
- P5 Fine-tuning: only after data rights manifest and sealed holdout exist.
- P6 Integration: UnifiedField, PeerLink, Sophia handshake, ledger, poller.
- P7 Verification: offline security suite, reproducibility, Muse verification, Zach approval.

## 10. Branch and evidence protocol

Branch: `worker/W3-13-sovereign-open-weight-moe`  
Main remains untouched. Do not merge. Do not create a PR unless requested and permitted by the owner gate.

Evidence directory:
```
evidence/W3-13/
  00-scope-and-approvals.md
  01-hardware-inventory.json
  02-model-registry.json
  03-license-provenance/
  04-routing-tests/
  05-parity-benchmarks/
  06-security-privacy/
  07-integration/
  08-muse-verification.md
  09-zach-approval.md
  manifest.sha256
```

Evidence naming: `W3-13_<area>_<YYYYMMDDTHHMMSSZ>_<run-id>.<ext>`. Store test command, commit SHA, environment, artifact hashes, exit code, and limitations. Do not fabricate evidence files or claim runtime checks not run.

## 11. Definition of done

- [ ] Model registry contains exact revisions, license artifacts, provenance, checksums, and admission decisions.
- [ ] No unresolved license or model-card ambiguity for production models.
- [ ] Router is deterministic at policy boundary and bounded at execution boundary.
- [ ] Existing local Ollama models pass adapter smoke tests.
- [ ] UnifiedField endpoint contract integrated and health-checked.
- [ ] PeerLink and Sophia handshake pass mutual-auth, replay, expiry, and policy mismatch tests.
- [ ] `heavenzfire.event.v1` schema, hash chain, signature, and redaction tests pass.
- [ ] Offline inference egress test demonstrates no unauthorized network calls.
- [ ] Ability-parity matrix has measured baseline and confidence intervals.
- [ ] Fine-tune pipeline uses only authorized data and sealed holdout.
- [ ] Muse verification evidence recorded without claiming access to proprietary weights.
- [ ] Zach explicitly approves.
- [ ] No merge to `main`.

## 12. Current honest status

**Completed in this worker session:** architecture design; candidate capability roster; routing, serving, fine-tuning, evaluation, security, integration, ledger, hardware, and evidence specifications; worker branch created.

**Not completed or claimed:** model downloads; local hardware probe; model execution; parity scores; training; UnifiedField/PeerLink/Sophia runtime wiring; egress packet capture; Muse verification; Zach approval. These require a connected execution environment and captured evidence.

## 13. Source references

- Ollama API and embeddings: https://github.com/ollama/ollama/blob/main/docs/api.md
- Ollama structured outputs: https://github.com/ollama/ollama/blob/main/docs/capabilities/structured-outputs.mdx
- Ollama OpenAI compatibility: https://github.com/ollama/ollama/blob/main/docs/api/openai-compatibility.mdx
- vLLM LoRA serving: https://docs.vllm.ai/en/stable/features/lora/
- Qwen3 Embedding / Reranker release and Apache-2.0 statement: https://qwenlm.github.io/blog/qwen3-embedding/
- Qwen3 Embedding 4B card: https://huggingface.co/Qwen/Qwen3-Embedding-4B
- Qwen3 Reranker 0.6B card: https://huggingface.co/Qwen/Qwen3-Reranker-0.6B
- Whisper large-v3 card (Apache-2.0; hallucination caveat): https://huggingface.co/openai/whisper-large-v3
- Kokoro-82M card (Apache-2.0): https://huggingface.co/hexgrad/Kokoro-82M
- AudioCraft MusicGen license (code MIT, weights CC-BY-NC-4.0): https://github.com/facebookresearch/audiocraft/blob/main/model_cards/MUSICGEN_MODEL_CARD.md

All external model licenses must be rechecked against the exact downloaded artifact at admission time.
