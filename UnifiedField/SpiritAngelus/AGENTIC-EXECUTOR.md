# Spirit Angelus bounded local executor

This module is an execution primitive, not an unrestricted autonomous agent. It accepts a caller-supplied plan and a caller-supplied capability grant. It does not infer consent, start background work, invoke a shell, make network requests, or contact external services.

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
  // Grant only capabilities the human owner explicitly approved.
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

The caller is responsible for presenting the plan and capability request to the human owner before invoking the executor. Do not grant capabilities merely because a plan requests them.

## Tests

Run from the repository root:

```sh
node --test UnifiedField/SpiritAngelus/agentic-executor.test.cjs
```

## Explicit limitations

- This is not a process sandbox. It is deliberately limited to two filesystem actions and does not execute arbitrary code.
- Symlink checks reduce path escape risk but are not a substitute for OS-level isolation against concurrent filesystem mutation.
- The ledger is hash-linked for tamper evidence, not cryptographically signed or remotely witnessed.
- Browser storage cleanup and browser network egress enforcement are separate controls and are not established by this executor.
