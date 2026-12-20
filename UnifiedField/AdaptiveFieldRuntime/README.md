# HeavenzFire Adaptive Field Runtime (AFR) v0.1

AFR is a local, event-driven capability mesh. It replaces a fixed agent sequence with runtime matching between **intents** and currently available **registered capabilities**.

## Why this is not a linear pipeline

A conventional pipeline hard-codes a route such as A → B → C. AFR instead maintains a set of independent handlers and a set of intents. Whenever an intent arrives, an agent registers, or an execution finishes, the scheduler reevaluates the live field:

1. Find queued intents.
2. Find handlers whose declared capabilities satisfy an intent.
3. Exclude handlers at their concurrency limit.
4. Select a candidate using live load and configured weight.
5. Execute only the handler registered locally by the host.
6. Persist the result and reevaluate the remaining field.

No universal role order, fixed DAG, or generated task code is required. A task may be handled by any compatible agent; multiple unrelated intents can progress concurrently.

## Important engineering distinction

AFR does **not** remove binary computation from CPUs, and v0.1 is not a quantum computer or a claim of non-binary hardware. “Nonlinear” describes the coordination topology: dynamic graph-like relationships and feedback rather than a predetermined serial route.

## API

```js
const { AdaptiveFieldRuntime } = require('./adaptive-field-runtime.cjs');

const runtime = new AdaptiveFieldRuntime({
  ledgerPath: './state/afr-events.jsonl',
  maxAttempts: 2
});

runtime.registerAgent({
  id: 'local-researcher',
  capabilities: ['research', 'summarize'],
  maxConcurrent: 2,
  weight: 1,
  handler: async ({ intent, idempotencyKey, observe }) => {
    observe('handler.started', { agent: 'local-researcher' });
    // Call an explicitly configured local model/service here.
    // Never execute code or shell commands supplied in intent.payload.
    return { accepted: true, goal: intent.goal, idempotencyKey };
  }
});

runtime.submitIntent({
  goal: 'Compare two local benchmark reports',
  requires: ['research'],
  payload: { reportIds: ['baseline', 'candidate'] },
  priority: 10
});

await runtime.drain();
console.log(runtime.listIntents());
runtime.close();
```

## State and guarantees

- JSONL append-only event ledger; each event is synchronously written and fsynced.
- Queued intents survive restart. An interrupted running intent is requeued and may execute again.
- Replay truncates an incomplete final JSONL record to the last complete newline before accepting new appends. Malformed complete records fail closed and are not rewritten.
- Recovery tests cover 50 synthetic intents, interrupted work, a durable external idempotency-store simulation, byte-accurate torn UTF-8 tails, and child-process termination after intent-created, intent-started, external-side-effect, and intent-completed boundaries. These process-exit tests do not simulate physical power loss or storage-controller failure. A separate 50-intent scheduling test verifies that observed per-agent concurrency never exceeds each registered limit.
- Stable idempotency key is passed to handlers. External side effects must deduplicate it.
- At-least-once execution; **not** exactly-once.
- Single process / single authoritative writer in v0.1. Do not point multiple runtime processes at one ledger.
- Handlers are trusted local functions registered by the host. Intent payloads are data, never executable code.
- Capability matching is exact but is routing metadata, not authorization. Anyone able to call `registerAgent` in the same process can declare capabilities; the host must protect that API boundary.
- Authorization configuration and the agent, intent, and active-execution registries are private class state; shadowing similarly named public properties cannot replace them. The host must still prevent untrusted code from reaching the runtime object or trusted callback.
- Optional secure mode: set `authorizationRequired: true` and provide a trusted synchronous `authorize({ action, subjectId, request })` callback. Secure mode fails closed without the callback. It authorizes both `agent.register` and `intent.submit`; decisions must return `{ allowed, principalId, policyId, decisionId, authorizationRef }`. Every valid allow/deny decision is fsynced to `authorization_decision` before registration or intent creation. The host callback—not AFR—must authenticate the principal and validate the referenced approval. EventEmitter listeners remain observers and cannot grant approval.
- Intent payloads are copied as plain JSON data at submission. Functions, accessors, cycles, non-plain objects, sparse arrays, and prototype-sensitive keys are rejected.
- Listener exceptions and promise rejections are isolated from task-state transitions. A bounded in-memory `listenerFailures` diagnostic list records event name, error class, and time; raw error messages are deliberately not persisted. Async listeners are not awaited and must not be used as approval gates.
- Reusing an idempotency key with different goal, capabilities, payload, or priority is rejected.
- No network worker transport, distributed consensus, cryptographic agent identity, lease protocol, or multi-host failover in this increment.
- Observations are append-only signals for local listeners; they do not prove that an external sensor or physical process is real.
- `observe(type, data)` accepts a JSON object and rejects metadata whose UTF-8 JSON representation exceeds `maxObservationBytes` (default 16 KiB; configurable from 256 to 65,536 bytes). Rejected observations are not appended. This is a storage/resource bound, **not** PII or secret detection: callers must keep credentials, direct identifiers, health details, and unnecessary user content out of observation metadata.

## Validation target

Run the Node test suite in this directory. Deployment into the live Tasker/Orchestrator is a separate integration step and must not replace either service until adapter contracts and rollback are tested.
