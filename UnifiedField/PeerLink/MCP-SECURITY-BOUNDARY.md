# HeavenzFire MCP runtime security boundary

## Scope

This document describes the security controls implemented in the local workstation MCP runtime. The design is hybrid and local-first: the runtime does not send audit records to a third-party telemetry service.

## Trust boundaries

- Owner credential: bearer token is DPAPI CurrentUser protected on disk. The raw token is loaded only into the launcher/server process and is never written to the integrity ledger.
- Runtime state: OAuth state, integrity chain, and integrity anchor live under the per-user HeavenzFire state directory, outside the repository.
- MCP listener: loopback-only; bearer authentication is required for the MCP endpoint.
- Filesystem: authorized repository root and explicitly named extra roots only; existing path, symlink, hard-link, credential, and branch protections remain in force.
- Shell: arbitrary PowerShell is available only when explicitly enabled by the local launcher.
- ChatGPT app wrapper: this is a separate boundary from the server-side MCP tool inventory. Server-side tool availability does not prove that every tool is exposed as a top-level ChatGPT app function.

## Tamper-evident chain

Each authenticated MCP request and tool call is recorded as a JSONL event. Event payloads include:
- schema and monotonically increasing sequence;
- UTC timestamp and event kind;
- bounded metadata only (method, path, tool name, outcome, and bounded error code);
- previous event SHA-256;
- current event SHA-256;
- HMAC over the current event hash.

The HMAC key is derived in memory from the SHA-256 owner-credential hash using a domain-separated HMAC derivation. The raw bearer token and command arguments, file contents, command output, and tool result bodies are excluded from event details.

A separate HMAC-authenticated anchor records the latest sequence and head hash. The ledger fsyncs an event before advancing the anchor. If the process crashes after the event is durable but before the anchor update, startup verifies the full chain and safely advances the lagging anchor. An anchor ahead of the chain, altered event, malformed record, missing chain/anchor pair, wrong key, unsafe linked file, or invalid HMAC fails verification.

The authenticated MCP service fails closed when verification fails. The health endpoint reports an unhealthy status, the listener stops accepting new work, and normal startup refuses a corrupted chain.

## Runtime source baseline

The first explicit enrollment stores a baseline event in the authenticated chain. It records:
- Git branch and full HEAD;
- SHA-256 of the MCP entrypoint;
- SHA-256 of the integrity module;
- SHA-256 of the launcher;
- SHA-256 of the credential helper;
- SHA-256 of the watchdog and persistence installer.

Normal startup requires the current fingerprint to match the latest baseline. A missing or changed baseline blocks startup. After reviewing and version-controlling an intentional runtime change, the owner must explicitly invoke the local launcher with -RebaselineIntegrity. That switch is not used for routine restarts and is not exposed as a remote MCP tool.

The baseline currently covers the six listed runtime files, not every file in the repository or every process on Windows. Broader coverage can be added deliberately after mapping component ownership and avoiding accidental lockout.

## Version-control gates

The repository contains a versioned pre-commit hook under .githooks:
- refuses commits on main/master;
- rejects staged sensitive filenames;
- scans staged blobs for high-confidence private-key and credential patterns;
- runs git diff --cached --check;
- runs Node syntax checks and the PeerLink MCP, integrity, DPAPI, and PowerShell parser test suites when PeerLink files are staged.

The repository-local Git setting core.hooksPath must point to .githooks for automatic enforcement. Git hooks are a guardrail, not a cryptographic boundary: a user can bypass them with --no-verify or alter local Git configuration. A future CI workflow should independently run the same tests against the exact commit SHA before any push or merge. No push or merge is part of this work.

## Adversarial verification

The test suite exercises:
- event sequencing and previous-hash continuity;
- payload modification;
- chain truncation and rollback against the anchor;
- wrong HMAC key;
- malformed anchor;
- missing chain/anchor pair;
- crash recovery between event fsync and anchor update;
- missing runtime baseline fail-closed startup;
- runtime chain tampering causing the MCP service to return 503 and close its authenticated service boundary;
- existing path traversal, symlink, hard-link, secret-path, branch-write, network SSRF, and shell-default-off controls.

## Residual risks and honest limits

- HMAC is not a public-key digital signature. It proves integrity only while the owner-derived secret remains secret.
- A compromise of the logged-in Windows account or an administrator able to execute as that account can decrypt the DPAPI credential and can potentially forge a new chain or explicitly re-enroll changed source.
- The chain and anchor are stored in the same local state directory. Restoring an older valid copy of both may evade local rollback detection. A separately held, independently verified checkpoint is required for strong rollback detection.
- The baseline covers selected MCP runtime files, not all source files, Windows binaries, dependencies, firmware, or running processes.
- A local Git hook can be bypassed; it must be paired with independent CI checks and review.
- Local runtime security does not guarantee ChatGPT app availability or permanent connector access.
- The 22 server-side MCP tools and the eight top-level HeavenzFire Local app functions are different inventories. The app-backed plugin package currently exposes only an app-ID mapping and plugin manifest; changing its packaged files does not safely add MCP functions. The owning App source/configuration must be updated to expose the remaining functions, then read back and tested in ChatGPT.

## Operator checks

From UnifiedField/PeerLink:

```powershell
node --check .\heavenzfire-mcp.cjs
node --check .\mcp-integrity-ledger.cjs
node --test .\heavenzfire-mcp.test.cjs .\mcp-integrity-ledger.test.cjs .\windows-dpapi-provider.test.cjs .\windows-powershell-hardening.test.cjs
```

After intentional runtime changes have been reviewed and committed on the feature branch, use the local launcher with -Restart -EnableShell -RebaselineIntegrity once. Subsequent ordinary restarts must omit -RebaselineIntegrity. Query integrity_status or integrity_verify and compare the reported head against a separately retained checkpoint when one is available.
