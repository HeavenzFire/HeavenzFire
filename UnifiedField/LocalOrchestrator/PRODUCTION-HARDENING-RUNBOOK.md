# Local Orchestrator production hardening runbook

## Startup and limits
Startup validates loopback binding, port, timeout, queue and memory policy bounds before listening. Request bodies remain capped at 16 KiB; strings at 12,000 characters; nesting at 12; arrays at 256; object members at 128. Control bytes are rejected.

## Security and safe errors
JSON responses add no-store, nosniff, frame denial, restrictive CSP, referrer and permissions policies. Public errors use stable taxonomy values and never echo exception text, paths, credentials or provider bodies. Existing bearer auth and trusted-human approval remain authoritative.

## Resource policy and dependencies
Existing admission control, capacity governor, leases and provider timeouts remain the runtime controls. The new memory/queue values are validated policy bounds, not kernel-enforced RSS caps. CI uses Node 22 and built-in node:test; no new runtime dependency. Workflow permissions are read-only. Third-party workflow actions should be pinned to immutable commit SHAs before accepting external action supply-chain risk.

## Chaos/recovery procedure
Run the focused workflow. The chaos tests append a torn uncommitted WAL tail, restart a child process, and verify every newline-terminated committed record survives. ENOSPC is simulated during append and the failed record must not appear committed. Clock rollback is injected without changing host time. Provider outage maps to LOCAL_ONLY, storage failure to READ_ONLY, and queue saturation to BACKPRESSURE.

## Operations
configuration_invalid: correct local config without logging raw values.
payload_too_large or input_invalid: reject and retry with a bounded valid payload.
capacity_unavailable: honor admission/retry-after; never bypass admission.
storage_unavailable: stop writes, preserve WAL, restore storage, then replay.
internal_error: use existing opaque observability correlation; never dump environment variables, authorization headers or provider payloads.

## Limits
Disk-full is fault injection, not a physical full-volume test. Clock skew is injected. Existing torn-tail recovery is covered; arbitrary mid-file corruption is not recoverable. OS-level memory enforcement remains a deployment/container responsibility.
