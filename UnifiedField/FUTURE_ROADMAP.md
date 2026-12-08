# HeavenzFire Unified Field — Future Engineering Roadmap

**Purpose:** Build a practical, local-first, auditable multi-agent engineering system that improves its own performance without weakening safety, human authorization, privacy, or evidence standards.

**Operating principles**
- Real inference only. Never label simulated, mocked, or merely configured agents as operational.
- Every role must return a usable, role-specific result. Dependency failures must be explicit; synthesis cannot conceal missing prerequisites.
- Every claimed improvement must have a baseline, reproducible measurement, regression checks, and retained evidence.
- Keep inference local by default; preserve loopback binding, credential protection, explicit approval, append-only audit records, and least privilege.
- Resource-aware scheduling must adapt to measured RAM/CPU/thermal constraints and avoid loading multiple models concurrently on constrained devices.
- Windows and Android nodes must interoperate through authenticated, encrypted, versioned contracts; offline operation and eventual synchronization are first-class.
- Human review remains mandatory for consequential actions, releases, external communication, and changes to security boundaries.
- Public-benefit priorities: reliability, accessibility, child/family protection, resource conservation, and accountable institutions.

## Current verified baseline — 2026-11-12
- Windows host: 7.42 GiB visible RAM.
- Ollama 0.40.5 responds locally; Gemma 3 1B and Qwen 2.5 0.5B are installed.
- Orchestrator health reports 16 required roles and 26 role assignments.
- Current resource policy: maxParallel=1, contextTokens=2048, maxTokens=192, keepAliveSeconds=0, oneLoadedModelAtATime=true.
- Ollama and orchestrator were restarted; orchestrator health returned successfully.
- Last observed free RAM was approximately 0.70 GiB; admission controller reports high memory pressure and pauses nonessential work.
- No model was loaded at the time of the last observation.
- Previous actual 16-role run: 13 completed, 1 failed (Performance Analyst repetition-abort), 1 review-required (Release Manager repetitive/truncated), 1 blocked (Synthesis). Quality gate failed. This is the honest baseline, not a production-pass claim.
- A follow-up task exists in proposed state: 9c50f1d4-65c6-43cd-a133-8b0248e23a92. It has not been approved or executed.

## Delivery sequence

### 1. Stabilize the execution substrate
- Keep sequential model loading and unload-after-request.
- Diagnose resource pressure using process working sets and model residency; do not terminate user applications or unrelated services without explicit permission.
- Verify each model's actual runtime context and token limits from request payloads and inference metadata.
- Ensure one authoritative orchestrator instance owns the configured port and preserve gateway/llama-server services.
- Acceptance: health is green, memory admission is safe, no duplicate service ownership, both assigned models answer real prompts, and Ollama reports no residual loaded model after keep-alive zero.

### 2. Make role execution resilient
- Add narrowly scoped retry/recovery for provider repetition-abort errors; retry once with a shorter, reformulated role prompt and conservative sampling. Never loop indefinitely.
- Keep role-specific deliverables concise and enforce output budgets before dispatch.
- Distinguish provider errors, empty output, truncation, refusal, malformed output, and semantically unusable output.
- Preserve failed attempts and retry lineage in the report; do not silently replace evidence.
- Acceptance: all 16 roles produce usable outputs, each role's required deliverable is present, and no dependency is marked complete on empty or failed output.

### 3. Make synthesis and quality assurance real
- Synthesis consumes all required completed role outputs and cites role IDs as provenance.
- Structural checks are not semantic proof. Require independent adversarial/evidence review and a human-readable limitations section.
- Release Manager must verify the actual quality-gate report, not invent gate status or dates.
- Acceptance: 16/16 usable roles, synthesis completed, role diversity threshold passed, evidence audit passed, and semantic review signed off. Otherwise the run remains failed/review-required.

### 4. Continuous evidence-backed optimization
- Record baseline latency, tokens, memory high-water mark, failure rate, model residency, and role usefulness.
- Generate optimization proposals separately from applying changes.
- Run regression tests and compare against baseline; promote only improvements that preserve correctness, security, and reproducibility.
- Retain before/after artifacts, exact configuration, commit IDs, and rollback instructions.
- Acceptance: every promoted change has reproducible evidence and a rollback path.

### 5. Distributed Windows–Android execution
- Define versioned PeerLink messages, identity, authentication, replay protection, acknowledgements, idempotency, and bounded queues.
- Schedule work based on each node's real memory, compute, connectivity, battery, and thermal state.
- Support offline queues and conflict-aware synchronization; do not assume both devices are always connected.
- Acceptance: authenticated cross-device task handoff, verifiable receipts, resumable synchronization, and safe behavior during disconnects.

### 6. Long-term platform capabilities
- Persistent, provenance-aware knowledge with source, timestamp, confidence, and expiry.
- Privacy-preserving audit and accountability tooling.
- Hardware-aware model selection, quantization, and resource scheduling.
- Reproducible scientific and engineering workflows, benchmark suites, and signed release artifacts.
- Human-centered public-benefit applications with measurable outcomes.

## Immediate next action
Resolve the platform-blocked authenticated approval/execution step through the supported approval interface. Do not call internal task execution directly, forge approval state, bypass mesh authorization, or weaken credentials. Once the supported approval action is available, run the proposed task under the current sequential resource policy and retain the complete role report, quality-gate result, model/token/memory metrics, and semantic review.

## Release rule
The Unified Field is not declared fully operational until end-to-end execution, synthesis, persistence, security controls, recovery behavior, and semantic quality review all pass with retained evidence.


## Engineering update — 2026-11-12
- Added a single bounded recovery attempt for Ollama repetition-abort errors in the 16-role engine. The retry lowers the token budget to 65% of the original (minimum 16), sets deterministic temperature 0, and adds a concise recovery instruction. The first error and retry metadata are retained in the role record. Non-repetition errors are not retried.
- Corrected a corrupted role-prompt heading.
- Added regression coverage for the repetition-abort recovery path.
- Combined orchestrator regression suite: 23 tests passed, 0 failed.
- Synthetic test fixtures deliberately remain review_required when they do not satisfy semantic role-signal checks; passing unit tests is not evidence of a live 16-role quality-gate pass.
- git diff --check still reports trailing whitespace in pre-existing modified files. No broad whitespace cleanup was applied to avoid unrelated edits.
- The running orchestrator must be restarted to load the new retry code. No new live 16-role task has been approved or executed; the prepared task remains subject to the supported human-approval flow.
