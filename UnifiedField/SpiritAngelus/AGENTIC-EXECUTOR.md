# Spirit Angelus trusted, bounded executor

This module is a bounded local execution primitive, not an unrestricted autonomous agent. Its only public execution entry point is `executeApprovedPlan`. The function verifies fresh, task-bound approval through the same trusted-approval verifier used by the LocalOrchestrator, then evaluates Spirit Angelus policy, then executes the allowlisted plan.

It does not infer consent, start background work, invoke a shell, make network requests, or contact external services.

## Supported actions

- `read_file`: reads a regular workspace file up to 256 KiB and returns its content to the caller. Requires `workspace.read`.
- `create_artifact`: creates a new file (never overwrites) under `artifacts/spirit-angelus/`, up to 64 KiB, with mode 0600. Requires `artifact.create`.

Unknown operations abstain. Paths are workspace-relative, traversal and symlinks are rejected, and secret-looking path segments are denied. Evidence is appended to a hash-linked ledger under the same dedicated artifact directory. The ledger records task metadata, approval evidence digests, and content hashes—not file contents.

## Approval binding and LocalOrchestrator integration

The LocalOrchestrator exposes the authenticated `POST /api/tasks/:id/spirit-angelus-execute` route. The caller first builds an execution request and uses `buildApprovalGoal(request)` as the task's exact goal when creating the orchestrator task. The goal is a compact versioned string containing a SHA-256 digest of the canonicalized plan, sorted capabilities, policy input, workspace, and ledger path.

The task must then be approved through the existing LocalOrchestrator approval flow. That flow stores the verifier-backed approval evidence internally. The new execution route re-verifies the stored evidence, reserves the task against concurrent replay, and invokes `executeApprovedPlan` with the same trusted verifier. The evidence is never returned to the caller. On successful execution, the task is marked completed and the approval evidence is consumed. A modified plan, capability, policy field, workspace, or ledger path fails the goal binding.

Example request construction:

```js
const { buildApprovalGoal } = require('./agentic-executor.cjs');

const request = {
  workspace: process.cwd(),
  ledgerPath: 'artifacts/spirit-angelus/evidence.jsonl',
  sessionPolicy: currentSessionPolicy,
  capabilities: ['artifact.create'],
  plan: [{
    id: 'write-report',
    type: 'create_artifact',
    path: 'artifacts/spirit-angelus/report.txt',
    content: 'Owner-approved local report.\\n'
  }]
};

const goal = buildApprovalGoal(request);
// POST { goal } to /api/tasks.
// Approve that task through the existing trusted owner-approval flow.
// Then POST the exact request object to:
// /api/tasks/{returned-task-id}/spirit-angelus-execute
```

The existing approval verifier checks the evidence signature, age, action, task ID, and goal hash. The executor independently verifies the request hash and session policy. Keep the HMAC key local to the orchestrator's protected process configuration; never put it in source, plans, logs, or request bodies.

## Policy and authority

After trusted approval verification, the executor independently calls `evaluateSession`. It refuses execution unless the policy decision is `ALLOW`; opt-out, exhausted budgets, and sensitive-work local-inference requirements are honored. Capabilities are restricted to `workspace.read` and `artifact.create`. Plans are capped at 16 actions, all task IDs are validated before the first side effect, and the complete plan length is charged against any configured `maxRequests` budget before execution. Approval does not expand that allowlist.

## Tests

Run from the repository root:

```sh
node --test UnifiedField/SpiritAngelus/agentic-executor.test.cjs
```

## Explicit limitations

- The executor is not an OS process sandbox. It is deliberately limited to two filesystem actions and does not execute arbitrary code.
- Symlink checks reduce path escape risk but are not a substitute for OS-level isolation against concurrent filesystem mutation.
- The ledger is hash-linked for tamper evidence, not cryptographically signed or remotely witnessed.
- The route depends on the existing LocalOrchestrator approval interface to collect and verify owner approval; it does not manufacture consent.
- Browser storage cleanup and browser network egress enforcement are separate controls and are not established by this executor.
