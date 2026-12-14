# Unified Field Autonomous Loop v1

**Status:** isolated component prototype; branch-only; not wired to production dispatch.

## Purpose

Provide a bounded, fail-closed coordinator for the existing `autonomy-core.cjs` admission policy. The loop does not create agents, modify its own code, grant permissions, merge pull requests, deploy software, or contact providers directly. It calls injected adapters only after independent evidence and the existing ternary admission function allow a task.

## Execution sequence

For each task, in order:

1. Validate task identity, action, and risk class; reject duplicate task IDs and batches above `maxIterations` before starting.
2. Append a proposal event through the injected event adapter.
3. Call `verifyEvidence(task)`. Evidence must be `verified`, contain at least one reference, and carry four distinct role identities: `builderId`, `verifierId`, `adversaryId`, and `documenterId`.
4. Require `verifierVerdict: ACCEPT`, `adversaryVerdict: CLEAR`, and `documenterStatus: recorded`. The builder, verifier, adversary, and documenter identities must all be distinct. Missing, self-reviewed, challenged, or incomplete evidence abstains; no execution occurs.
5. Read safety state immediately before admission. `enabled === true`, `killSwitch === false`, and `isolationVerified === true` are all mandatory. Any unknown or unsafe state halts the loop.
6. Call the injected `admit` adapter. Production wiring must call `evaluateAutonomyAdmission` from `autonomy-core.cjs` with the original task policy, exact task-scoped approval, verified evidence, safety state, and resource budgets. Dispatch requires both decision `+1` and `autonomousDispatch === true`.
7. Irreversible actions are denied in this module even if an injected admission adapter incorrectly returns allow. Reversible writes and external effects additionally require an exact `approved` task/action match and an admission result that marks approval required. The approval adapter must authenticate Zach's authorization for merge/deploy-class actions.
8. Call the injected executor, append the completion/failure event, and continue only while within the configured bounds.

## Event adapter boundary

The loop emits compact event commands marked `targetSchema: heavenzfire.event.v1`. `appendEvent` must wrap each command in the repository's complete canonical event envelope (stream/event IDs, sequence, logical clock, session, producer, type, aggregate revision, correlation/causation, classification, consent, payload, and evidence references) and durably append it to the shared ledger. The local sequence in this prototype is diagnostic only; the canonical ledger adapter owns durable stream sequencing. A missing or failed append blocks dispatch or halts subsequent work. This prototype does not itself implement the canonical ledger adapter.

## Boundedness and stop conditions

- Default maximum batch: 8 tasks; hard maximum: 100.
- Default consecutive execution-failure threshold: 2; hard maximum: 10.
- Sequential dispatch only; no unbounded worker fan-out.
- Cancellation is checked between tasks.
- A safety gate failure halts the whole loop.
- Evidence incompleteness abstains that task; policy deny/abstain never dispatches it.
- Event append failure, safety-reader failure, or other control-plane failure halts the loop.
- If execution succeeds but its completion event cannot be appended, result is explicitly `executed_unrecorded`; the loop halts and must not claim durable completion.

## Minimal integration sketch

```js
const { createAutonomousLoop } = require('./autonomous-loop.cjs');
const { evaluateAutonomyAdmission } = require('./autonomy-core.cjs');

const loop = createAutonomousLoop({
  verifyEvidence: task => independentReviewAdapter(task),
  admit: input => evaluateAutonomyAdmission(input),
  execute: (task, context) => authorizedCapabilityAdapter(task, context),
  appendEvent: event => canonicalEventLedger.append(event),
  readSafety: () => safetyMonitor.snapshot()
});

const report = await loop.run(reviewedTaskBatch, { signal });
```

The names above are adapter interfaces, not existing production services. Do not wire the sketch to live actions until each adapter has its own tests, provenance checks, and explicit capability policy. External effects require exact task-scoped approval; irreversible actions are denied both here and by the existing admission core. Zach retains merge and deployment authority.

## Verification

From the repository root:

```powershell
node --check UnifiedField/FieldCore/autonomous-loop.cjs
node --test UnifiedField/FieldCore/autonomous-loop.test.cjs
```

The component tests cover bounded batches, duplicate IDs, independent-role separation, self-review rejection, irreversible-action denial, task-scoped approval, abstention, evidence errors, safety kill-switch behavior, append failures, cancellation, failure thresholds, re-entry, and completion-record failure.

## Known gaps

- No durable `heavenzfire.event.v1` adapter is included; the adapter must serialize all writers because the existing evidence-ledger contract specifies a single-writer model and this loop does not provide an inter-process lock.
- No production evidence verifier or independent sub-worker runtime is included.
- No production executor, capability registry binding, restart recovery, or persistent loop checkpoint is included.
- Role identity values are only as trustworthy as the injected verifier; they must be authenticated and independently recorded by the real evidence system.
- This is a sequential coordinator, not a continuously running daemon or proof of continuous presence.
- No merge, deployment, or live dispatch has occurred.
