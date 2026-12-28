# Multi-Model Orchestration: GPT + Gemini + Muse

**Repository:** `HeavenzFire/HeavenzFire`  
**Evidence branch:** `ternary/gemini-wire`  
**Evidence HEAD:** `a9b83f7b11cfffcab9439b00de8dffebaeb9925a`  
**Dossier branch:** `docs/multimodel-dossier-20261228`  
**Prepared:** 2026-12-28

## Executive description

HeavenzFire implements a provider gateway and a classical parallel model mesh. The service exposes one authenticated local API surface and routes model calls to provider-specific adapters. Its default mesh includes local Qwen, local Gemma-backed Muse, Google Gemini, and OpenAI GPT.

The integration is not a merger of model weights. Each model remains an independently called provider/runtime. The mesh shares a prompt, collects responses, records provider/model identity and latency, retains failures, and can synthesize a result while preserving disagreement.

## How the three seats are wired

| Seat | Runtime / provider | Configuration | Evidence status |
|---|---|---|---|
| Muse | Local Ollama; default model `gemma3:1b` | `MUSE_MODEL`, `OLLAMA_BASE_URL` | Implemented as a local workflow persona/model alias |
| Gemini | Google Gemini API | `GEMINI_API_KEY`, `GEMINI_MODEL` | Server-side adapter implemented; owner reports smoke test passed |
| GPT | OpenAI Responses API | `OPENAI_API_KEY`, `GPT_MODEL` or `OPENAI_MODEL` | Server-side adapter implemented |

Muse clarification: the inspected README explicitly describes Muse as a creative-response role backed by local Ollama `gemma3:1b`. It does not establish a separate external Muse service connection. Do not describe this as a verified external Muse API integration unless new source and runtime evidence establishes that.

## Request and response flow

1. A caller submits an authenticated request to the HeavenzFire API.
2. The API validates the request and selects the mesh mode.
3. The mesh creates one request for each configured target, with each target's system instruction and the shared user prompt.
4. Provider dispatch routes:
   - `ollama` to the configured local Ollama endpoint;
   - `gemini` to Google's `generateContent` endpoint using the server-side API key header;
   - `openai` to the OpenAI `/responses` endpoint using server-side bearer authentication.
5. In `superposition` mode, the service returns successful model responses and failed-target records.
6. In `collapse-fast` mode, it returns the first successful non-empty response. Current adapters do not cancel losing requests.
7. In `collapse-consensus` mode, the service waits for settled responses, calculates lexical Jaccard similarity, preserves failed-target records, and sends the collected responses to a synthesis model. The synthesis instructions explicitly require preserving disagreement and identifying unsupported claims.

The lexical agreement score is a text-overlap heuristic. It is not a probability, a factuality score, independent verification, or proof of consensus.

## Where the implementation lives

- `services/heavenzfire-api/README.md` — API routes, provider configuration, mesh behavior, security limitations, and swarm description.
- `services/heavenzfire-api/server.cjs` — HTTP service, authentication, Gemini adapter, OpenAI adapter, provider dispatch, and route handling.
- `services/heavenzfire-api/model-mesh.cjs` — default model targets, parallel evaluation, failure retention, lexical agreement, and synthesis.
- `services/heavenzfire-api/agent-swarm.cjs` — specialist role fan-out used by the swarm endpoint.
- `.github/workflows/gemini-agent.yml` — Gemini browse-executor workflow with a ternary ledger.
- `.github/workflows/gemini-smoke.yml` — Gemini provider smoke workflow.

## API key and credential handling

The inspected server implementation reads provider credentials from process environment variables. Gemini sends its key in the `x-goog-api-key` header; OpenAI sends its key as a bearer token. The API README directs operators to keep keys in a local shell or secret store and never in frontend code, repository files, task JSON, logs, or chat.

This dossier intentionally contains variable names and provider flow only. It must never contain the actual key, a token, a secret value, or a screenshot that reveals one. The GitHub Actions workflow references `secrets.GEMINI_API_KEY`; that reference is not evidence of the secret's value or of the secret being disclosed.

## What the Gemini workflow demonstrates

The workflow `.github/workflows/gemini-agent.yml`:

- receives a task and a bounded swarm-size input;
- injects `GEMINI_API_KEY` from GitHub Actions secrets into the job environment;
- calls Gemini as the browse-executor;
- limits browsing to an allowlist and validates redirect destinations in the inspected revision;
- writes a ternary ledger and workflow summary;
- labels the conceptual roles Muse = conductor, GPT = verifier, Gemini = browse-executor.

Important limitation: in the inspected workflow, the Muse/GPT-to-Gemini messages are represented as ledger entries; they are not evidence of live Muse and GPT provider calls or independent sign-off during that workflow run. The workflow's successful Gemini execution must not be presented as a successful three-provider end-to-end run.

The workflow's swarm mode measures repeated Gemini calls with a concurrency ceiling of three. It is not a test of sixteen independent model instances.

## Test and validation status

- **OWNER-REPORTED — PASS:** Gemini smoke test passed, as reported by the project owner in the conversation on 2026-12-28.
- **PRIOR RUN EVIDENCE:** GitHub Actions run `52377048971` was previously inspected as a successful Gemini executor run on commit `50b5091ccdf726d035b18144bc61ac8a144962b8`. That run is on an earlier revision than the evidence HEAD recorded above; retain the exact commit distinction.
- **IMPLEMENTED:** local API tests are documented as testing health redaction, authentication, model listing, and request validation without paid provider calls.
- **NOT YET VERIFIED:** live simultaneous execution of local Muse/Gemma, Gemini, and GPT through `/v1/mesh/run` with all three outputs captured from one run.
- **NOT YET VERIFIED:** independent GPT/Muse verification of Gemini's fetched source and final claims, recorded as distinct runtime events.
- **NOT YET VERIFIED:** production latency, throughput, uptime, recovery time, quota behavior under load, or production deployment.

## Reproducible next validation

Run this only in a controlled environment with operator-provided secrets already configured. Do not print or echo secret values.

1. Record the exact repository, branch, full HEAD SHA, Node version, and service configuration with secret values redacted.
2. Run the provider-free unit suite and record exact pass/fail/skip counts.
3. Start the API bound to loopback with a high-entropy local bearer token.
4. Confirm health output does not expose credential values.
5. Submit one bounded request to `POST /v1/mesh/run` in `superposition` mode with Muse, Gemini, and GPT targets.
6. Capture each target's provider, model, status, latency, and response hash; redact content if it contains private data.
7. Submit a second request in `collapse-consensus` mode.
8. Verify that failed providers remain visible and that disagreement is not silently discarded.
9. Have an independent verifier inspect the source evidence and response artifacts.
10. Repeat with one provider deliberately unavailable; confirm the other outputs and failure record remain available.
11. Record token usage, request count, wall-clock duration, per-provider latency, and error classes.
12. Publish no result externally until the owner reviews and explicitly approves it.

## Safe professional claim

> Built a local-first multi-provider AI orchestration service that routes requests across local Ollama models and hosted Google Gemini and OpenAI APIs. Implemented parallel model evaluation, failure retention, lexical agreement scoring, and disagreement-preserving synthesis, with provider credentials held server-side. Gemini smoke testing has been reported as passing; complete three-provider runtime validation and independent sign-off remain separate verification milestones.

Use this wording until a live three-provider run and independent review are attached.
