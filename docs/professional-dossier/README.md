# HeavenzFire Professional Dossier

**Owner / founder:** Zachary Dakota Hulse  
**Engineering identity:** HeavenzFire  
**Repository:** `HeavenzFire/HeavenzFire`  
**Dossier branch:** `docs/multimodel-dossier-20261228`  
**Evidence base:** `ternary/gemini-wire` at `a9b83f7b11cfffcab9439b00de8dffebaeb9925a`  
**Prepared:** 2026-12-28

## Purpose

This dossier is one evidence-backed record adapted for three audiences:

1. **Employment:** resume, technical portfolio, project case studies, and demonstrated skills.
2. **Funding:** mission, problem, solution, development milestones, budget assumptions, and measurable impact.
3. **Independent technical validation:** source provenance, architecture, test evidence, security review, benchmarks, limitations, and reproducibility.

The technical record is the source of truth. Career and funding materials must not claim more than the technical record supports.

## Evidence labels

- **VERIFIED:** independently reproduced or confirmed by a named source/run and exact revision.
- **IMPLEMENTED:** present in source code or configuration, but not independently validated end to end.
- **OWNER-REPORTED:** reported by the project owner; supporting run/log evidence is not yet attached.
- **IN PROGRESS:** work underway.
- **PROPOSED:** design direction not yet implemented.
- **UNKNOWN:** available evidence is insufficient.

## Initial verified project profile

HeavenzFire contains a local-first API service with provider adapters for Gemini, OpenAI, and local Ollama; a four-target model mesh; and a bounded 16-role specialist fan-out endpoint. The model mesh is implemented in `services/heavenzfire-api/model-mesh.cjs` and provider dispatch is implemented in `services/heavenzfire-api/server.cjs`.

The four default mesh seats are:

- Qwen — local Ollama model.
- Muse — local Ollama `gemma3:1b` persona by default.
- Gemini — Google Gemini API.
- GPT — OpenAI Responses API.

Important accuracy note: in the inspected service documentation, **Muse is a workflow persona/model alias backed by local Gemma, not a separately verified external Muse service**. The Gemini/GPT/Muse labels in the separate GitHub Actions workflow are not, by themselves, proof that all three providers executed and independently signed off in that workflow.

## Current evidence boundary

- **IMPLEMENTED:** server-side Gemini provider adapter reads `GEMINI_API_KEY` from process environment and sends it in the `x-goog-api-key` request header.
- **IMPLEMENTED:** OpenAI provider adapter reads `OPENAI_API_KEY` from process environment and calls the Responses API.
- **IMPLEMENTED:** model mesh dispatches its configured targets in parallel, retains individual failures, computes lexical Jaccard agreement, and optionally asks a synthesis model to preserve disagreement.
- **IMPLEMENTED:** bounded specialist swarm supports up to 16 concurrent role calls, subject to capacity admission.
- **OWNER-REPORTED:** Gemini smoke test passed. Attach the exact run URL, run ID, commit SHA, job logs, and test output before presenting this as independently verified in an external application.
- **NOT YET PROVEN:** one live end-to-end run in which the configured Muse, Gemini, and GPT providers all execute the same task, persist their individual outputs, and have independent verification/sign-off recorded.
- **NOT CLAIMED:** production deployment, measured production availability, a worldwide developer percentile, or a validated 16-independent-model-instance swarm.

## Dossier contents

- [Multi-model orchestration: GPT + Gemini + Muse](./multi-model-orchestration.md)
- [Evidence register and validation plan](./evidence-register.md)

## Release discipline

All evidence must identify repository, branch, full HEAD SHA, source paths, test command, test counts, and workflow run IDs where applicable. Keep secrets out of commits, reports, logs, screenshots, and portfolio artifacts. No claim is promoted from owner-reported or implemented to verified without independent evidence.

No changes to the default branch are made by this dossier. No merge, external submission, outreach, spending, or publication is authorized by creating these documents.
