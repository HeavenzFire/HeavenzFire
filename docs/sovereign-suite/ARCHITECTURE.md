# Sovereign Suite Architecture

## Deployment profiles

- **Local desktop:** UI and service run on the same machine; data directory and keyring are user-selected.
- **Self-hosted:** same services run on user-owned hardware; remote access is opt-in and protected by TLS plus device authentication.
- **Air-gapped:** local operations and exports remain available; network sync is disabled, not simulated.
- **Hybrid sync:** optional user-operated relay transports encrypted operations/objects. The relay must not possess content keys.

All profiles use the same data formats and migration logic. Hosted HeavenzFire infrastructure is not a dependency.

## Service topology

```
UI / CLI
  ├── Mail API ───── IMAP adapter / SMTP submission / JMAP adapter
  ├── Calendar API ─ CalDAV adapter / iCalendar codec
  ├── Docs API ───── CRDT engine / snapshot & export
  ├── Drive API ──── encrypted object store / sync adapter
  └── Local search and notification index
          │
  Local database + append-only operation journal
          │
  Keyring / device identity / backup & restore
```

The UI calls authenticated local APIs. Adapters never receive unrestricted filesystem access. Background workers receive narrowly scoped capabilities and persist checkpoints before acknowledging remote progress.

## Common operation envelope

Every replicated operation has:
- `schema_version`
- `operation_id` (random unique identifier)
- `workspace_id` and `actor_device_id`
- `created_at` (UTC; informational, not a total-order guarantee)
- `causal_parent_ids` or a module-specific version vector
- `operation_type` and validated payload
- integrity digest and, where configured, actor signature

Reject unknown required schema versions. Preserve unknown optional fields during import/export where safe. Deduplicate by operation ID. Never infer authority from timestamps.

## Synchronization rules

1. Persist local intent before attempting network I/O.
2. Use protocol cursors/ETags/state tokens; do not rely on timestamps alone.
3. Retry transient failures with bounded exponential backoff and jitter.
4. Treat authentication, authorization, validation, and key errors as non-retryable until user action.
5. Never interpret an expired cursor as permission to delete local data; perform a safe resync.
6. Keep tombstones until all enrolled replicas have acknowledged the deletion or the user explicitly purges history.
7. Surface conflicts with provenance and a reversible resolution path.
8. A sync acknowledgement means the remote endpoint accepted the operation, not that every replica has applied it.

## Module-specific details

### Mail
- IMAP: support UID-based synchronization, UIDVALIDITY changes, CONDSTORE/QRESYNC when advertised, IDLE with reconnect fallback, MIME parsing, and server-side folder semantics.
- SMTP: submission with STARTTLS or implicit TLS as required by the server; validate certificates; never downgrade silently. Keep send state as queued/sending/accepted/failed/unknown.
- JMAP: negotiate capabilities; persist account IDs, mailbox IDs, EmailState and MailboxState; use changes/query/get/set and upload/download flows. Handle state mismatch by refetching changes.
- Drafts and sent copies are local-first. A timeout after SMTP submission is an ambiguous outcome; do not blindly resend and create duplicates.
- Standard IMAP/SMTP do not provide end-to-end encryption by themselves. Optional message-level encryption must be explicit and interoperable (for example OpenPGP/S/MIME).

### Calendar
- Implement CalDAV discovery, principal/home-set lookup, collection listing, sync-token, ETag, conditional PUT/DELETE, and server capability detection.
- Parse and emit RFC 5545 iCalendar with timezone identifiers, recurrence rules/exceptions, attendees, alarms, and unknown-property preservation.
- Use If-Match / ETag for edits. On 412/precondition failure, fetch latest resource and present a merge/review path.
- Invitations and scheduling messages are not assumed to be delivered merely because a local event exists.

### Documents
- Put the CRDT behind a stable adapter so the implementation can change without changing the export contract.
- Define document IDs, actor IDs, operation encoding, schema migrations, snapshot format, and deterministic export.
- Offline edits append to a durable journal; reconnect merges causally without last-write-wins data loss.
- ACL checks happen before accepting remote operations. A valid CRDT operation is not automatically an authorized operation.
- Support plain-text/Markdown import-export first; add ODT/DOCX only with round-trip fixtures and explicit fidelity limits.

### Drive
- Encrypt file contents before upload with per-workspace data keys wrapped by a user-controlled root key.
- Use authenticated encryption with unique nonces; bind object ID, workspace ID, and format version as associated data.
- Keep filenames and directory metadata encrypted when the threat model requires metadata privacy; document any unavoidable server-visible metadata.
- Chunk large files, hash plaintext and ciphertext separately, verify every downloaded chunk, and resume interrupted transfers.
- Use immutable object versions plus manifests. Resolve concurrent edits as distinct versions; never silently overwrite.
- Deletion uses tombstones and delayed garbage collection after replica acknowledgement and retention policy.

## Local storage and API

- SQLite is a suitable initial transactional local index/journal; migrations must be numbered, transactional, and tested from prior versions.
- File bytes live in an application-owned data directory, never in a path supplied without canonicalization and boundary checks.
- Bind local service sockets to loopback by default. Remote binding requires explicit configuration and authenticated TLS.
- Use capability-scoped APIs; no arbitrary shell, arbitrary path, or unrestricted SQL endpoints.
- Search indexes are derived data and rebuildable. Exclude encrypted content from plaintext indexes unless the user explicitly enables local decryption/indexing.

## Import, export, backup

- Mail: RFC 5322/MIME .eml, mbox where supported, plus a manifest for labels/folders and attachments.
- Calendar: .ics per resource and collection-level export.
- Docs: Markdown/plain text plus native CRDT archive and version metadata.
- Drive: original file bytes plus a portable encrypted archive and manifest.
- Full backup includes database, object manifests, encrypted objects, schema versions, and recovery metadata. Keys are separately protected and never embedded unencrypted.
- Restore is tested into a clean directory and must verify hashes before exposing data.
