# HeavenzFire finish plan — evidence-gated milestones

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire.

**Operating constraints:** branch-only engineering; no main writes, merges, publishing, outreach, spending, or contact without separate explicit authorization. Zero telemetry by design. No real patient/family data in dry-runs. Do not convert aspirations into measured claims.

## Evidence ledger: claimed vs measured

### Measured inputs supplied by Zach (TUF report; not independently re-run in this repository session)

- PR #429 was merged to main at `90555fb63f462c5865c68fa1abc784845fe803d4`.
- Ollama was reachable and listed `qwen2.5:3b`, `gemma3:1b`, `gemma3:latest`, `qwen2.5:0.5b`, `heavenzfire-runtime`, `heavenzfire`, and `llama3.2:1b`.
- ComfyUI was reachable and listed `Realistic_Vision_V5.1_fp16-no-ema.safetensors` and `v1-5-pruned-emaonly-fp16.safetensors`.
- Ollama reasoning completed. The 768x1024 image step with the 3b model resident froze the 8 GB machine; Zach interrupted polling with Ctrl+C.
- Therefore the demo did **not** PASS. No image/Forge/save/verify completion is claimed from that run.

### Not yet measured

- A complete light-mode run and its disk verification.
- A separate offline PASS with online fallback disabled and network disconnected.
- Pediatric guardian workflow dry-run, sponsor/counsel readiness, lawful first-family service, verified payments, public-data accounting, or deployment independence.

## Gate 1 — light-mode E2E PASS, then offline PASS

1. On the TUF, use `OLLAMA_MODEL=qwen2.5:0.5b`, `COMFY_CHECKPOINT=v1-5-pruned-emaonly-fp16.safetensors`, and defaults `COMFY_WIDTH=512`, `COMFY_HEIGHT=768`, `COMFY_STEPS=20`.
2. Confirm probe; run; capture exact run ID, exit code, result.json, ledger.jsonl, image SHA-256, Forge inbox manifest, and verify output.
3. Require Ollama reason backend, real PNG/JPEG over 10,000 bytes, matching saved/inbox hashes, valid ledger chain, and successful disk verify. A staged inbox is not proof of Human Forge UI ingestion; record UI import separately.
4. Only after light PASS, optionally attempt the heavier Realistic Vision checkpoint as a separately identified run.
5. For offline PASS, disable/unset all online fallback variables, disconnect external networking, rerun the complete local pipeline, and preserve the same evidence bundle. Any remote fallback, missing artifact, or unverifiable step is not an offline PASS.

## Gate 2 — pediatric guardian dry-run

- Use synthetic fixtures only: fictional child, fictional guardian, fictional care team, and synthetic records.
- Exercise consent/guardian authority, least privilege, revocation, audit trail, escalation, and fail-closed behavior.
- No real patient/child records, clinical decisions, money, or external messages. No claim of clinical safety or production readiness from a dry-run.
- Pass only with reproducible tests, independent review, and a documented failure/abstention path.

## Gate 3 — first family, lawfully

- Do not onboard or serve a real family until an appropriate fiscal sponsor and qualified counsel have reviewed and authorized the operating, privacy, safeguarding, liability, and funds-handling model.
- No sponsor is presumed contacted, committed, or approved. No legal/tax status is presumed.
- Families-served counter remains **0** until a qualifying family service is independently evidenced and any required payment is verified. Never count a prospect, test account, synthetic case, or unpaid/uncleared transaction.
- No solicitation, outreach, payment collection, or service activation is authorized by this plan.

## Gate 4 — missing-children public-data accounting

- Restrict research/accounting to lawful, public, aggregate or appropriately de-identified sources and their stated terms.
- Publish no personal dossiers, location trails, identity linkages, contact details, or individual surveillance.
- Do not infer or claim a geographic corridor, route, network, or causal pattern without robust independently reviewed evidence. No corridor is currently claimed.
- Document source provenance, date, definitions, deduplication, uncertainty, bias, and suppression rules. Prefer aggregate counts and explicit unknowns.

## Gate 5 — peaceful systems boundary

The system must prohibit weapons development, targeting, tactical intelligence, and individual surveillance. Enforce the boundary in authorization policy, interfaces, logs, tests, and release criteria—not only in marketing language. Deny or abstain on ambiguous requests pending authorized human review. No operational targeting capability is an accepted milestone.

## Gate 6 — independence

- Target a hybrid architecture: useful online/offline operation, self-hosted control of core workloads and data, zero telemetry, and transparent user-controlled egress.
- Use lawful, properly licensed models, weights, software, and data. Maintain a bill of materials, license/provenance records, reproducible setup, and export/backup/restore procedures.
- Demonstrate that core workflows function without a proprietary hosted dependency; document any remaining dependency and its failure mode.
- Independence is a design direction until measured through repeatable offline tests, restore drills, and dependency audits.

## Direction, not measurement

Zach's stated extinction-prevention / existential-risk language is a mission direction and prioritization lens. It is **not** a measured outcome, scientific finding, or demonstrated reduction in extinction risk. Report concrete harm-reduction work and evidence separately from aspirations.

## Release rule

A milestone advances only when its stated artifacts, test commands, raw outputs, exact commit SHA, and independent verification are attached. Report **VERIFIED**, **CLAIMED (user-reported)**, **INFERRED**, and **UNKNOWN** separately. Missing evidence means NOT VERIFIED, not success.
