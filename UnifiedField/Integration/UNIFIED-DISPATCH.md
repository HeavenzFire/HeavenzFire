# Unified Field dispatch bridge (H3–H8)

This branch adds a fail-closed adapter path from owner-approved Dots tasks through the authenticated 16-role LocalOrchestrator to read-only GitHub commit evidence and back to the local Dots journal.

## H3 — Dots lease and task identity

A Dots task must already be owner-approved and queued. The dispatcher renews its fenced lease every 15 seconds during local execution (60-second lease extension by default); the dedicated PeerLink inference worker renews every 15 seconds with a 300-second lease extension. Both verify the same worker ID and lease generation on every heartbeat and refuse to mark success if heartbeat renewal fails. Its input must contain:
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

`unified-http-adapters.cjs` supplies the Dots, Orchestrator, and GitHub adapters. Configure `HF_DOTS_TOKEN` and `HF_ORCHESTRATOR_BEARER_TOKEN` in the dispatcher's protected process environment; never put them in the repository or logs. The default service origins are `http://127.0.0.1:18799` for Dots and `http://127.0.0.1:18797` for LocalOrchestrator. Override them with `HF_DOTS_URL` and `HF_ORCHESTRATOR_URL`; both must remain loopback HTTP origins.

When another service already owns port 18799, select a free loopback port for Dots by setting `HF_DOTS_PORT` when launching `UnifiedField/Dots/dots.cjs`, and set `HF_DOTS_URL` to the matching origin in the dispatcher process. Do not stop or replace the service already using 18799.

Then construct:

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

- LocalOrchestrator health is live on loopback port 18797 and reports 16 configured roles, `maxParallel: 1`, provider `openai`, model alias `heavenzfire-unified`, authenticated loopback gateway transport, and an approval verifier. This proves process/configuration health, not 16 separate running agents or completed task execution.
- PeerLink health reports one connected peer, zero queued tasks, zero active leases, and `worker_isolation_attested: false`.
- Port 18799 is occupied by a different service whose health identifies it as `heavenzfire-agent`, not `heavenzfire-dots`. The Dots server supports a configurable port; the dispatcher now supports matching loopback URL overrides.
- The current tool shell does not expose `HF_DOTS_TOKEN` or `HF_ORCHESTRATOR_BEARER_TOKEN`. Orchestrator health independently reports `authConfigured: true` and `approvalVerifierConfigured: true`; its bearer is not available to this dispatcher process. The Dots owner key, Dots token, and task-bound Dots approval have not been verified or supplied to this workflow.
- The local checkout and pushed remote branch are on `hardbake/local-orchestrator-dots` at `4f0cc5c63bc0afc36cb3791549e9295bdd2694ee`. Existing untracked files are preserved.
- No live Dots task was created, approved, leased, or dispatched. No orchestrator task was created, approved, or run. No merge, deployment, spending, outreach, or publication occurred.
