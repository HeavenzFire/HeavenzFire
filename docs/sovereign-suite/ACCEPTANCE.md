# W5-3 Acceptance and Evidence Matrix

**Current result:** specification only. No runtime implementation or passing test suite is claimed by this document.

A row passes only with an executable test, command, environment, observed output, and retained CI artifact or reproducible local evidence.

| ID | Area | Acceptance test | Required evidence |
|---|---|---|---|
| PRIV-01 | Privacy | Run all core flows with network egress blocked | Mail/calendar/docs/drive local workflows succeed; no undeclared network calls |
| PRIV-02 | Privacy | Inspect DNS and HTTP(S) destinations during startup and sync | Destination allowlist and packet/log evidence |
| KEY-01 | Keys | Generate, wrap, rotate, revoke, and recover workspace keys | Deterministic test vectors; no plaintext key in logs/storage |
| KEY-02 | Encryption | Flip ciphertext/tag/AAD/object ID bits | Every tampered object rejected |
| MAIL-01 | IMAP | Initial sync, incremental UID sync, UIDVALIDITY reset, reconnect | Fixture server transcript and duplicate-free mailbox assertions |
| MAIL-02 | SMTP | TLS success, invalid cert, auth failure, timeout-after-submit | No downgrade; ambiguous send not blindly resent |
| MAIL-03 | JMAP | Capability negotiation, state changes, state mismatch, upload/download | Protocol fixture transcript and state-cursor assertions |
| CAL-01 | CalDAV | Discovery, sync-token, ETag conditional update, 412 conflict | RFC 5545 fixtures and no lost update |
| CAL-02 | iCalendar | Timezones, DST, recurrence exceptions, unknown properties | Import/export round-trip fixtures |
| DOC-01 | CRDT | Concurrent offline edits from >=3 actors, reorder, duplicate, replay | Convergence and idempotence properties |
| DOC-02 | ACL | Unauthorized actor submits a valid CRDT operation | Operation rejected and audit event emitted |
| DRIVE-01 | Drive | Chunked upload/download, interruption/resume, hash mismatch | Byte-identical restore and corruption rejection |
| DRIVE-02 | Conflict | Concurrent rename/edit/delete from multiple devices | No silent overwrite or premature garbage collection |
| PORT-01 | Portability | Export all four modules, then import into clean profile | Manifest, checksums, counts, and fidelity report |
| BACK-01 | Recovery | Restore full backup into a clean machine/profile | Verified objects and readable records after key recovery |
| MIG-01 | Migration | Upgrade each supported schema version and interrupt migration | Transaction rollback and data-integrity report |
| SEC-01 | Input safety | MIME/HTML/ICS/office files with malformed or hostile payloads | Sanitization and resource-limit assertions |
| SEC-02 | Local API | Cross-origin, DNS rebinding, unauthenticated and path traversal probes | Requests denied; no filesystem escape |
| SUP-01 | Supply chain | Dependency/license/SBOM/signature verification | Pinned lockfiles, SBOM, signed build provenance |
| PERF-01 | Scale | 100k mail headers, 10k calendar events, 1GB file, 50MB doc | Hardware, dataset, p50/p95 latency, memory and throughput report |

## Required release gates

- Unit, integration, protocol-compatibility, migration, and end-to-end tests pass.
- Offline mode is exercised with egress denied, not merely a UI toggle.
- No data-loss regression in conflict, cursor-reset, migration, or restore tests.
- Threat model and privacy claims are reviewed against observed behavior.
- Export and restore tested without access to any HeavenzFire-hosted service.
- Every known limitation is listed; no mock adapter is represented as a live protocol implementation.

## Evidence record template

```yaml
workstream: W5-3
branch: feat/w5-3-sovereign-productivity-suite
commit: <sha>
environment: <OS/runtime/dependency versions>
commands:
  - command: <exact command>
    exit_code: <integer>
    result: <observed summary>
tests:
  passed: <integer>
  failed: <integer>
  skipped: <integer>
network_egress: <blocked | allowlisted | not tested>
artifacts:
  - <CI URL or reproducible artifact path>
limitations:
  - <known limitation>
review:
  muse: pending
  zach: pending
```
