# HeavenzFire Tasker v0.1

A local-first, persistent scheduler for HeavenzFire Unified Field. Tasker is designed to replace reliance on hosted reminder quotas for work that can be executed by the user's own machine.

## Current scope

- One-time jobs and fixed-interval recurring jobs (minimum interval 60 seconds).
- Durable JSONL task snapshots using the existing LocalOrchestrator task ledger and its exclusive file lock, append, fsync, and torn-tail recovery behavior.
- Registered-handler execution only. Job payloads are data; they are never interpreted as shell commands or code.
- Pause, resume, cancel (scheduled/paused jobs only), run-now, bounded retry with exponential backoff, and restart recovery. Running jobs cannot be cancelled until cooperative handler abort is implemented.
- One worker / one writer in v0.1. Handler calls receive a stable idempotency key for each attempt.
- Bounded payload and result sizes; secret-bearing field names and common bearer/API-key material are rejected before persistence; handler errors are sanitized.
- Scheduler skips missed interval occurrences instead of running a burst of stale jobs after downtime.

## Architecture

\`createTasker({ ledgerPath, handlers, onEvent })\` loads persisted jobs and exposes:

- \`create(input)\`
- \`get(id)\` / \`list()\`
- \`pause(id)\` / \`resume(id)\` / \`cancel(id)\`
- \`runNow(id)\` / \`tick()\`
- \`start()\` / \`stop()\`

Handlers are explicitly registered by the host process. The scheduler has no shell, browser, arbitrary URL-fetch, GitHub-write, or model-generated-code execution capability. Credentials must be supplied to an approved handler through its host environment/secret store, never in a job payload or result. A handler may call an approved adapter, and should be idempotent because a process can crash after an external side effect but before recording success.

## Job schema

Interval example:

\`\`\`js
tasker.create({
  name: 'Daily PR review snapshot',
  handler: 'github.pr-snapshot',
  payload: { repository: 'HeavenzFire/HeavenzFire', pullNumber: 168 },
  schedule: { kind: 'interval', intervalMs: 24 * 60 * 60 * 1000 },
  maxAttempts: 3
});
\`\`\`

One-time example:

\`\`\`js
tasker.create({
  name: 'One-time audit',
  handler: 'unified-field.audit',
  payload: { scope: 'local-runtime' },
  schedule: { kind: 'once', runAt: '2026-12-04T15:00:00.000Z' }
});
\`\`\`

## Run tests

From the repository root:

\`\`\`powershell
node --check .\UnifiedField\Tasker\tasker.cjs
node --test .\UnifiedField\Tasker\tasker.test.cjs
\`\`\`

Tests use temporary ledgers and deterministic handlers; they do not claim that a production daemon, Windows service, Android worker, notification channel, or live GitHub adapter has been deployed.

## v0.1 limitations and next gates

- Fixed intervals are elapsed-time schedules, not local-wall-clock cron. Daily jobs run every 24 hours from their creation/next-run anchor; DST does not alter that interval.
- The host process must call \`start()\`; this package is an engine, not yet a Windows service or dashboard.
- Single-writer/single-worker only. Multi-process leases, distributed locking, and Android/Linux dispatch are not implemented here.
- A handler that performs an external action must use the provided idempotency key. Delivery is at-least-once across crash boundaries, not exactly-once.
- No notifications are sent by this engine. The host can subscribe to \`onEvent\` and provide a local notification adapter.
- Consequential actions remain behind explicit approval in the Unified Field task contract. Scheduling a job does not grant authority to execute arbitrary operations.

## Read-only GitHub PR monitor handler

`github-pr-monitor.cjs` exports `createGitHubPrMonitorHandler()`. Register it as `github.pr-monitor` in the Tasker host. It performs GET-only reads of the pull request, reviews, issue comments (metadata only; no comment bodies), and workflow runs for the current head SHA. It compares a SHA-256 snapshot fingerprint with the previous successful result, establishing a silent baseline on first run and returning `changed=true` only for later changes. A GitHub token is optional for public repositories and, if needed, is read from `HF_TASKER_GITHUB_TOKEN`; it must never be placed in the job payload. No GitHub writes, approvals, or merges are performed.

Example job payload: `{ repository: 'HeavenzFire/HeavenzFire', pullNumber: 168 }`. Combine it with a 24-hour interval for daily checks. The engine records the latest snapshot; a host notification adapter is still required to surface change alerts.

## Windows loopback service

On Windows PowerShell 5.1, from the repository checkout:

```powershell
.\\UnifiedField\\Tasker\\Start-HeavenzFireTasker.ps1 -Action Start
.\\UnifiedField\\Tasker\\Start-HeavenzFireTasker.ps1 -Action Status
```

The launcher creates `%LOCALAPPDATA%\\HeavenzFire\\Tasker`, generates a 256-bit bearer token if needed, restricts the state/token ACL to the current user, SYSTEM, and Administrators, and starts the Node service on `127.0.0.1:18810`. It stores the task ledger and logs in that directory. The service requires the token for all job-management routes; only `/health` is unauthenticated. Stop with `-Action Stop`. This is a hidden user-session process, not a Windows service. Install per-user automatic logon startup with `-Action InstallStartup`; remove it with `-Action RemoveStartup`. The scheduled task runs at the signed-in user's logon with limited privileges and starts the same loopback-only service. No administrator elevation is requested.

Use the PowerShell client to manage jobs:

```powershell
.\\UnifiedField\\Tasker\\Invoke-HeavenzFireTasker.ps1 -Action List
.\\UnifiedField\\Tasker\\Invoke-HeavenzFireTasker.ps1 -Action Create -Name 'Daily PR 168 monitor' -Handler 'github.pr-monitor' -PayloadJson '{"repository":"HeavenzFire/HeavenzFire","pullNumber":168}' -IntervalSeconds 86400
# Copy the returned job ID, then establish the initial silent baseline:
.\\UnifiedField\\Tasker\\Invoke-HeavenzFireTasker.ps1 -Action RunNow -JobId '<job-id>'
```

The GitHub handler performs read-only API calls. A first run establishes a baseline; subsequent changed snapshots are written to the Tasker log as `tasker_change_detected`. No approval, merge, comment, or other GitHub write is performed. The engine does not yet create Windows toast notifications; inspect the Tasker log or job result for detected changes.

## Windows change notifications

When the read-only GitHub monitor observes a changed snapshot, the Tasker host launches `notify-windows.ps1` using Windows PowerShell 5.1 and submits a native Windows toast under the signed-in user's session. The title/message are passed as Base64 arguments and XML-escaped before insertion. The adapter does not include PR comment bodies, tokens, or other credentials in the notification. The Tasker log records whether submission succeeded; Windows Focus Assist, notification permissions, and session state can still suppress display.

Install automatic per-user startup:

```powershell
.\UnifiedField\Tasker\Start-HeavenzFireTasker.ps1 -Action InstallStartup
Get-ScheduledTask -TaskName 'HeavenzFire Tasker'
```

Remove automatic startup:

```powershell
.\UnifiedField\Tasker\Start-HeavenzFireTasker.ps1 -Action RemoveStartup
```

## Durable replay quarantine and job-manager enforcement

The replay quarantine registry is persisted through the existing LocalOrchestrator TaskLedger as an append-only JSONL WAL. Each append uses the ledger's exclusive inter-process lock and fsync; startup reloads the latest quarantine records and fails closed on malformed ledger records. The default path is adjacent to the Tasker job ledger with a `.quarantine.jsonl` suffix; set `quarantinePath` to override it.

Tasker loads this registry before recovering interrupted jobs, blocks quarantined jobs from scheduling/resume/dispatch, and exposes `tasker.quarantine(id, details)` plus `listQuarantined()`. The authenticated local Tasker API accepts `POST /api/jobs/:id/quarantine`. Active handlers receive an AbortSignal; quarantine aborts cooperative handlers and prevents the job from being marked successful or retried. A handler that ignores AbortSignal cannot be forcibly terminated by JavaScript; handlers must honor the signal around cancellable work.
