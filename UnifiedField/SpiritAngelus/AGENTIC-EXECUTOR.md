# Spirit Angelus trusted, bounded executor

This module is a bounded local execution primitive, not an unrestricted autonomous agent. Its only public execution entry point is `executeApprovedPlan`. The function verifies fresh, task-bound approval through the same trusted-approval verifier used by the LocalOrchestrator, then evaluates Spirit Angelus policy, then executes the allowlisted plan.

It does not infer consent, start background work, invoke a shell, make network requests, or contact external services.

## Supported actions

- `read_file`: reads a regular workspace file up to 256 KiB and returns its content to the caller. Requires `workspace.read`.
- `create_artifact`: creates a new file (never overwrites) under `artifacts/spirit-angelus/`, up to 64 KiB, with mode 0600. Requires `artifact.create`.

Unknown operations abstain. Paths are workspace-relative, traversal and symlinks are rejected, and secret-looking path segments are denied. Evidence is appended to a hash-linked ledger under the same dedicated artifact directory. The ledger records task metadata, approval evidence digests, and content hashes—not file contents.

## Approval binding and LocalOrchestrator integration

The orchestrator's existing trusted approval flow signs/verifies `execute_task` evidence against `taskId` and `goalHash`. To bind that approval to the exact Spirit Angelus execution request, create the orchestrator task with the exact string returned by `buildApprovalGoal(request)`. That value includes a SHA-256 digest of the canonicalized plan, sorted capabilities, policy input, workspace, and ledger path. The orchestrator hashes that goal and verifies the signed approval against the task ID and resulting goal hash.

After the owner approves the task through the existing LocalOrchestrator approval flow, pass the task's exact ID, goal, and approval evidence to `executeApprovedPlan`. Use the same configured trusted verifier as the orchestrator (for the existing DPAPI-backed verifier, construct it from the local `HF_APPROVAL_HMAC_KEY`; never place that key in source, plans, logs, or this repository).

```js
const { createDpapiApprovalVerifier } = require('../LocalOrchestrator/dpapi-approval-verifier.cjs');
const { executeApprovedPlan, buildApprovalGoal } = require('./agentic-executor.cjs');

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

// Submit this exact goal to POST /api/tasks. Then use the existing
// LocalOrchestrator approval route to obtain task.approvalEvidence.
const taskGoal = buildApprovalGoal(request);
const approvalVerifier = createDpapiApprovalVerifier(process.env.HF_APPROVAL_HMAC_KEY);

const result = await executeApprovedPlan({
  ...request,
  taskId: approvedTask.id,
  taskGoal: approvedTask.goal,
  approvalEvidence: approvedTask.approvalEvidence,
  approvalVerifier
});
```

The task goal must match the request exactly. Changing even one capability, path, policy field, or plan byte invalidates the approval. The verifier also checks the evidence's signature, age, action, task ID, and goal hash. The executor records the trusted approval's identifiers and evidence digests in its local hash-linked ledger.

The verifier is deliberately injected: the executor does not read credentials or create its own approval key. The local process that owns the approval verifier must protect the key and must not expose it to the model or task payload.

## Policy and authority

After trusted approval verification, the executor independently calls `evaluateSession`. It refuses execution unless the policy decision is `ALLOW`; opt-out, exhausted budgets, and sensitive-work local-inference requirements are honored. Capabilities are restricted to `workspace.read` and `artifact.create`. Approval does not expand that allowlist.

## Tests

Run from the repository root:

```sh
node --test UnifiedField/SpiritAngelus/agentic-executor.test.cjs
```

## Explicit limitations

- The executor is not an OS process sandbox. It is deliberately limited to two filesystem actions and does not execute arbitrary code.
- Symlink checks reduce path escape risk but are not a substitute for OS-level isolation against concurrent filesystem mutation.
- The ledger is hash-linked for tamper evidence, not cryptographically signed or remotely witnessed.
- This module exposes a trusted-verifier adapter; it does not itself create the LocalOrchestrator task or perform the human approval interaction. Those steps must occur through the existing orchestrator flow.
- Browser storage cleanup and browser network egress enforcement are separate controls and are not established by this executor.
