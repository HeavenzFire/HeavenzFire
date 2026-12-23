# Spirit Angelus bounded local executor

This module is an execution primitive, not an unrestricted autonomous agent. It accepts a caller-supplied plan, capability grant, and current Spirit Angelus session-policy input. The executor calls `evaluateSession` itself and refuses to act unless the policy decision is `ALLOW`. It does not infer consent, start background work, invoke a shell, make network requests, or contact external services.

## Supported actions

- `read_file`: reads a regular workspace file up to 256 KiB and returns its content to the caller. Requires `workspace.read`.
- `create_artifact`: creates a new file (never overwrites) under `artifacts/spirit-angelus/`, up to 64 KiB, with mode 0600. Requires `artifact.create`.

Unknown operations abstain. Paths are workspace-relative, traversal and symlinks are rejected, and secret-looking path segments are denied. Evidence is appended to a hash-linked ledger under the same dedicated artifact directory. The ledger records task metadata and content hashes, not file contents.

## Example

```js
const path = require('node:path');
const { executePlan } = require('./agentic-executor.cjs');

const report = executePlan({
  workspace: process.cwd(),
  ledgerPath: 'artifacts/spirit-angelus/evidence.jsonl',
  // The caller must obtain explicit owner approval before constructing this policy input.
  // The executor independently enforces consent, opt-out, supported GPC, budgets and sensitive-work rules.
  sessionPolicy: { entries: [], preferences: { consentGranted: true } },
  // Grant only the minimum capabilities approved for this exact plan.
  capabilities: ['workspace.read', 'artifact.create'],
  plan: [
    { id: 'inspect-readme', type: 'read_file', path: 'README.md' },
    {
      id: 'write-summary',
      type: 'create_artifact',
      path: 'artifacts/spirit-angelus/first-output.txt',
      content: 'Human-approved local artifact.\n'
    }
  ]
});
```

The caller is responsible for presenting the exact plan and capability request to the human owner before invoking the executor. Do not grant capabilities merely because a plan requests them. The policy input is caller-supplied: this gate enforces the declared policy state, but does **not** cryptographically prove human identity, bind a signed approval to the plan, or prevent a malicious caller from fabricating `consentGranted`. Integration with the LocalOrchestrator's trusted task-approval verifier is still required before this can be treated as an end-to-end human authorization boundary.

## Tests

Run from the repository root:

```sh
node --test UnifiedField/SpiritAngelus/agentic-executor.test.cjs
```

## Explicit limitations

- A passing policy evaluation is not proof of human approval; the orchestrator's task-bound trusted approval evidence must be wired into this executor before live autonomous use.
- This is not a process sandbox. It is deliberately limited to two filesystem actions and does not execute arbitrary code.
- Symlink checks reduce path escape risk but are not a substitute for OS-level isolation against concurrent filesystem mutation.
- The ledger is hash-linked for tamper evidence, not cryptographically signed or remotely witnessed.
- Browser storage cleanup and browser network egress enforcement are separate controls and are not established by this executor.
