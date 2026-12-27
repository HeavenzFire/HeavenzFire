# Unified Field dispatch bridge (H3–H8)

This branch adds a fail-closed adapter path from owner-approved Dots tasks through the authenticated 16-role LocalOrchestrator to read-only GitHub commit evidence and back to the local Dots journal.

## H3 — Dots lease and task identity
A Dots task must already be owner-approved and queued. Its input must contain:
- `orchestratorTaskId`: an existing LocalOrchestrator task UUID;
- `candidateCommit`: a 40-character commit SHA.

Dots approval is not converted into Orchestrator approval. Both must independently exist.

## H4 — GitHub evidence
The adapter checks the exact SHA in `HeavenzFire/HeavenzFire` using the authenticated GitHub CLI read-only `gh api repos/HeavenzFire/HeavenzFire/commits/{sha}`. It never creates issues, pushes, opens PRs, or writes to GitHub.

## H5 — Local execution
The HTTP adapter calls only the loopback Orchestrator API. Execution uses the existing `POST /api/tasks/{id}/run` endpoint, which re-verifies the Orchestrator's own trusted approval before dispatch. No arbitrary shell or browser execution is added.

## H6 — Lifecycle
The bridge records `queued → leased → running → succeeded|failed|abstained`. The Orchestrator remains single-slot. A task is not claimed until Dots approval, independent Orchestrator approval, exact candidate-SHA binding, and GitHub commit evidence all pass.

## H7 — Hash ledger
`unified-dispatch.cjs` writes a local append-only SHA-256 chain with sequence numbers and previous-hash links. Verification fails closed on truncation, reordering, or tampering. Use one dispatcher writer per ledger file.

## H8 — Verification
Focused tests cover ternary decisions, approval separation, commit binding, lifecycle outcomes, loopback-only HTTP, bearer separation, and ledger tamper detection. A passing stub test proves adapter logic, not that live service credentials, Dots health, PeerLink workers, or external model execution are available.

## Wiring
`unified-http-adapters.cjs` supplies the Dots, Orchestrator, and GitHub adapters. Configure `HF_DOTS_TOKEN` and `HF_ORCHESTRATOR_BEARER_TOKEN` in the dispatcher's protected process environment; never put them in the repository or logs. Then construct:

```js
const { createHttpAdapters } = require('./unified-http-adapters.cjs');
const { createHashLedger, createUnifiedDispatch } = require('./unified-dispatch.cjs');
const adapters = createHttpAdapters();
const dispatcher = createUnifiedDispatch({
  ...adapters,
  ledger: createHashLedger(process.env.HF_UNIFIED_LEDGER_PATH)
});
```

Call `dispatcher.dispatchOne()` from a single-slot local scheduler. Do not auto-create or auto-approve either Dots or Orchestrator tasks. Do not run until both local services respond healthily and protected credentials are configured.

## Current deployment boundary (2026-12-26)
- LocalOrchestrator health is live on loopback port 18797 and reports 16 configured roles, `maxParallel: 1`, provider `openai`, model alias `heavenzfire-unified`, and authenticated loopback gateway transport. This proves configuration/health, not 16 separate running agents.
- PeerLink `/health` has reported one peer, zero leases, and `worker_isolation_attested: false`.
- Dots port 18799 has a listener, but the unauthenticated health request timed out during this inspection; the authenticated task API was not probed because the dispatcher's Dots token is not present in this shell.
- The live shell did not contain `HF_DOTS_TOKEN` or `HF_ORCHESTRATOR_BEARER_TOKEN`; the adapter therefore abstains until protected process credentials are configured.
- No dispatch was submitted and no live Dots or Orchestrator task was changed.
