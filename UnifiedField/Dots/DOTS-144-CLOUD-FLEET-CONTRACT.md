# Dots 144-Worker Cloud Fleet — Implementation Contract

Status: design contract; not yet an implemented or dispatched worker fleet.
Base: `hardbake/local-orchestrator-dots`
Work branch: `hardbake/dots-144-cloud-fleet`

## Objective

Extend Dots so the local owner-governed supervisor can submit bounded, authenticated work to GitHub-hosted ephemeral workers. The target is a logical fleet of at least 144 registered worker slots. A slot is a worker identity/capability and does not imply 144 simultaneous GitHub-hosted runner allocations. Actual concurrency is constrained by repository/org plan quotas, runner availability, workflow concurrency policy, and budget/approval.

## Verified baseline and gaps

- Dots API is loopback-only and has signed owner approvals, append-only hash-chained journal, leases, fencing, and bounded retries.
- The existing Dots README explicitly states GitHub workflow dispatch is not enabled.
- The current PeerLink Dots adapter executes inference through the local PeerLink runtime; it is not a GitHub Actions dispatcher.
- The LocalOrchestrator cloud runner is a one-shot ephemeral runner entrypoint; its presence does not prove local-to-GitHub task dispatch.
- Local service status observed during this work: Dots health online; LocalOrchestrator online; orchestrator reports 16 roles but maxParallel=1 and activeRuns=0. This is a point-in-time observation.
- Local available RAM observed at the same time was approximately 0.55 GB. Do not increase local model/process concurrency as part of this work.

## Target architecture

1. **Owner plane (local):** Dots remains the sole authority for task creation, approval, pause/resume, retry policy, lease authority, and final acceptance. Owner private keys and GitHub credentials never enter task payloads or artifacts.
2. **Dispatch adapter:** a narrowly scoped GitHub App installation token or equivalent short-lived credential is injected at runtime. No PAT, private key, or token is stored in the repository, logs, artifacts, or Dots journal.
3. **Cloud ingress:** GitHub Actions workflow accepts a small schema-validated dispatch envelope containing task ID, idempotency key, task type, bounded non-secret input, policy version, and expected source revision. It must reject arbitrary shell, arbitrary URLs, arbitrary repository refs, and credential-bearing input.
4. **Worker pool:** 144 logical worker identities are provisioned as a bounded matrix/queue. Each job has a stable worker ID, declared capabilities, unique attempt ID, bounded runtime, and least-privilege permissions. The scheduler respects GitHub concurrency and quota limits; it queues excess work rather than claiming all 144 are simultaneously executing.
5. **Result channel:** workers upload bounded structured result artifacts and signed provenance. The dispatcher polls/receives completion, validates run identity, source SHA, worker identity, artifact digest, schema, and idempotency key, then submits the result to Dots through an authenticated local bridge.
6. **Acceptance:** Dots completes a task only after verifying the current lease generation and accepted evidence. Missing, stale, malformed, or untrusted evidence remains pending/abstained; never convert an absent result into success.
7. **Independent verification:** implementation workers cannot self-approve. A separate test/verification job checks code, tests, artifact hashes, workflow permissions, and policy compliance.

## Worker capacity model

- `target_slots=144` is the logical registered worker target.
- `max_in_flight` is a separately configured operational limit, never assumed to be 144.
- `max_in_flight` must be no greater than the actual GitHub Actions concurrency allowance and approved resource budget.
- Queue depth, accepted, dispatched, running, completed, failed, cancelled, timed-out, and abstained counts must be separately reported.
- Scale-out is gradual: 1 -> 4 -> 16 -> 32 -> 64 -> 144 logical slots, with a verification gate at each step.
- No hidden paid resource consumption. Any billable runner class or external service requires explicit owner authorization.

## Required invariants

- Keep Dots bound to loopback; do not expose port 18799.
- Preserve the independent LocalOrchestrator approval gate. Dots approval must not silently satisfy it.
- Exactly one Dots process may write a journal until multi-process locking is implemented.
- Use task-specific signed approval, expiring leases, heartbeat, lease fencing, bounded retries, and idempotency.
- Pause prevents new claims/dispatches. In-flight jobs are cancelled or allowed to finish according to an explicit, auditable policy; no false claim that pause terminates remote work.
- Use least-privilege workflow permissions, pin third-party actions to immutable commit SHAs, and avoid `pull_request_target` for untrusted code.
- Never put secrets in artifacts, task payloads, logs, or prompts.
- Preserve branch-only development. No merge to main, production deployment, destructive action, or credential rotation is implied by this contract.

## Implementation slices

1. Define versioned dispatch/result schemas and validation tests.
2. Implement a GitHub dispatch adapter with injected short-lived credential provider and no credential persistence.
3. Add a workflow_dispatch ingress workflow with minimal permissions and strict input validation.
4. Add a bounded worker matrix/queue and worker identity registration.
5. Implement result artifact/provenance validation and Dots completion bridge.
6. Add pause, cancellation, lease expiry, retry, duplicate-delivery, stale-result, and replay tests.
7. Add fleet capacity/queue telemetry that reports counts without logging secrets or full prompts.
8. Validate 1 worker, then staged concurrency, then 144 logical slots.
9. Publish evidence and measured limits; do not label the fleet deployed until end-to-end local dispatch -> GitHub execution -> verified result -> Dots acknowledgement passes.

## Acceptance test

A test task created and owner-approved in local Dots must:
- be dispatched to GitHub using the configured short-lived credential provider;
- execute on a GitHub-hosted worker with a stable worker identity;
- produce a structured artifact whose digest and provenance validate;
- return to the originating Dots task with matching task ID and lease generation;
- be acknowledged as completed only after independent verification.

The reverse path (cloud-originated task to local worker) is a separate opt-in capability and must retain local owner approval.

## Current status

This document is a design/implementation contract only. No GitHub workflow dispatch was performed, no 144 workers were launched, no credentials were read or changed, and no production deployment occurred.
