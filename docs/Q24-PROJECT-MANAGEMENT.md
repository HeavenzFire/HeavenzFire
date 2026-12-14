# Q24 — Offline-first project management

## Scope

A standard-library Python/SQLite domain layer for projects, tasks, dependencies,
Kanban columns, Gantt timeline rows, worker hierarchy, and an append-only audit
ledger. It is local-only: the module has no HTTP client, socket, telemetry, or
background synchronization behavior.

## Run

From the repository root:

\`\`\`sh
python -m unittest tests.test_project_management -v
\`\`\`

The implementation uses only Python standard-library modules.

## Data model

- Projects own tasks.
- Tasks carry status, priority, start/due dates, optional estimate, and optional worker assignment.
- Dependencies are directed task-to-prerequisite edges. Cycle creation is rejected.
- A task cannot move to \`done\` while any prerequisite is unfinished.
- Kanban output groups tasks by \`backlog\`, \`todo\`, \`in_progress\`, \`blocked\`, \`done\`, and \`cancelled\`.
- Gantt output is a stable timeline-row dataset; a rendering client can display it as bars.
- Worker levels are \`macro → meso → micro → quantum\`; each child must be strictly lower than its parent.

## Offline sync and ledger

\`export_events()\` produces a versioned event bundle. \`import_events()\` records
incoming events idempotently, rejects event-ID/content collisions, and returns
import/duplicate counts. No network transport is implemented or initiated.
Imported events are retained in the ledger but are **not replayed into project
tables**. A separate reconciliation/application policy must validate and apply
remote changes; conflicts must remain visible for human review. This avoids
silently overwriting local state.

The SQLite database enables foreign keys, WAL journaling, and FULL synchronous
commits. It is a local ledger, not distributed consensus or exactly-once execution.

## Security and governance

- No telemetry, analytics, cloud dependency, or outbound network code.
- No credentials or personal data are required by the schema.
- Synchronization transport is intentionally outside this module and must be
  explicitly authorized, authenticated, and default-deny.
- No worker can approve its own privileged operation through this data model.
- This feature branch is not authorized to merge itself. GPT prepares; Muse
  independently verifies; Zach approves; only then may a maintainer merge.

## Measured verification

The six tests in \`tests/test_project_management.py\` were run locally with
Python's unittest runner on 2026-12-14. Recorded result: 6 tests, 0 failures,
0 errors. This is unit-test evidence for the domain layer only—not evidence
of a production UI, multi-device sync transport, enterprise deployment,
encryption-at-rest, or full repository CI.
