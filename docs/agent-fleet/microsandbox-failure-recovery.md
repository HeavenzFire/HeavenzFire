# MicroSandbox failure containment and recovery

**Author:** Zachary Dakota Hulse a.k.a. HeavenzFire

## Scope

This stage adds explicit cancellation and timeout handling to the bounded Docker worker path, and exercises the existing local lease registry's retry and stale-result rules. It does not add a distributed scheduler or claim exactly-once execution.

## Container interruption

- Each Docker invocation receives a host-side --cidfile inside its private staging directory.
- A caller cancellation or host timeout aborts the Docker client process.
- The host waits briefly for the client process to settle, then reads and validates the container ID.
- The host issues docker rm --force with the validated container ID to terminate and remove a still-running container.
- A missing or malformed container ID, or a failed removal command, is reported as cleanup: unconfirmed; the sandbox result is always non-passing.
- A normal non-interrupted docker run --rm reports cleanup: docker-auto-remove.
- The staging directory is removed in a finally block.

A successful cleanup result is based on the Docker CLI removal command returning exit code zero. It is not a substitute for an independent daemon inventory or host-level forensic check.

## Worker cancellation and evidence

- runSandboxedWorkerTask accepts an optional AbortSignal and forwards it to the sandbox.
- Already-aborted tasks are rejected before the executor starts.
- Timeout and cancellation are distinct failure reasons.
- The adapter rejects malformed JSON, wrong task identity, wrong handler, wrong iteration count, mismatched input digest, malformed output, mismatched output digest, and non-completed status.
- Temporary task staging is removed in a finally block on success and failure.

## Lease expiry, retry, and idempotency

The existing append-only local worker lease registry provides bounded recovery:

- Expired leases return tasks to the queue only while the configured attempt budget remains.
- A stale lease token cannot complete a task after a later attempt has claimed it.
- A completed task cannot be completed a second time with the same token.
- Retryable failures become terminal when the attempt ceiling is reached.
- Duplicate task enqueue with identical identity and payload is idempotent; conflicting reuse of a task ID is rejected.

This is local filesystem coordination, not a distributed consensus or transactional exactly-once guarantee. A worker may perform computation more than once after lease expiry; only one current lease may publish completion into the registry.

## Acceptance evidence required

The acceptance workflow must run:

1. Unit tests for Docker policy, timeout removal, cancellation, and fail-closed cleanup.
2. Worker adapter tests for corrupt evidence and cancellation propagation.
3. Lease-registry tests for expiry, retry ceilings, stale-token rejection, and duplicate completion rejection.
4. A live Docker timeout test that requires exitCode=124, cleanup=removed, and passed=false.
5. The existing bounded worker smoke and two-process/four-task Docker pilot.

Mocked executor tests validate host control flow only. The live Docker timeout step is required before claiming container termination/removal behavior was exercised against Docker.

## Explicit limitations

- No claim of exactly-once execution, distributed consensus, production autonomy, or multi-host recovery.
- No retry of a completed task and no acceptance of stale lease results.
- A cleanup result of unconfirmed is a hard failure, not a warning.
- This remains a deterministic sha256.v1 synthetic worker; LLM inference remains outside this container path.
