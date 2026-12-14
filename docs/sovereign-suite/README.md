# W5-3 — Sovereign Productivity Suite

**Status:** architecture and acceptance contract; implementation is not yet claimed.
**Branch:** `feat/w5-3-sovereign-productivity-suite`
**Scope:** first-party mail, calendar, collaborative documents, and encrypted file storage.

## Product boundary

A self-hostable, local-first suite whose user can operate without a vendor account or hosted control plane. Network services are optional and replaceable. The user owns the data, encryption keys, backups, and server.

### Non-negotiable properties

- No advertising, analytics, telemetry, tracking pixels, or behavioral data extraction.
- No mandatory cloud account, third-party identity provider, or remote AI service.
- Offline read/write for local mail cache, calendar, documents, and drive workspace.
- Explicit, inspectable sync; no silent deletion or destructive conflict resolution.
- Standard protocol and format support; export must not require a running HeavenzFire server.
- Secure defaults, least privilege, auditable migrations, and human-controlled recovery.

## Fractal module boundaries

| Module | Contract | Primary boundary |
|---|---|---|
| Mail | IMAP4rev2, SMTP submission, JMAP Core/Mail where supported | Provider adapter; local message store |
| Calendar | CalDAV (RFC 4791), iCalendar (RFC 5545) | Collection/resource adapter |
| Docs | CRDT document model with deterministic snapshot/export | Document engine; sync transport |
| Drive | Encrypted content-addressed object store | Local filesystem adapter; sync transport |
| Identity | Local user/keyring and device enrollment | Key custody; authorization |
| Sync | Durable operation log, cursors, retries, conflict policy | Per-module sync workers |
| Shell | Unified search, navigation, notifications, settings | UI only; no privileged data access |

Modules communicate through versioned, typed events. The event bus is not a substitute for authorization: each command is checked at the service boundary.

## Recommended implementation sequence

1. Shared foundations: configuration, local database migrations, key management, event envelope, backup/restore.
2. Drive: encrypted object format, manifest, resumable sync, conflict-safe rename/delete.
3. Calendar: CalDAV discovery, sync tokens, ETag conditional writes, iCalendar round trips.
4. Mail: IMAP IDLE/UIDVALIDITY handling, SMTP submission, JMAP capability negotiation and state cursors.
5. Docs: CRDT selection behind an adapter, offline operation log, snapshot compaction, export.
6. Unified shell: local search, cross-module navigation, notifications, permission prompts.
7. Interoperability, migration, restore drills, security review, and performance tests.

## Explicit non-goals

- Reimplementing public mail delivery infrastructure or pretending a client can guarantee delivery.
- Claiming end-to-end encryption for standard IMAP/SMTP/CalDAV servers. Those protocols commonly expose plaintext to the provider unless an additional, compatible encryption layer is used.
- Treating CRDT convergence as authorization, confidentiality, or proof of user identity.
- Automatically importing, deleting, or sending user data without explicit user action.

## Definition of done

The acceptance matrix in `ACCEPTANCE.md` must be satisfied by executable tests and recorded evidence. A protocol adapter, mock, demo, or architecture document alone is not a production-ready service.
