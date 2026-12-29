# WAL compaction

The compactor provides a checksummed JSON snapshot plus a sequence-numbered append-only tail. Each WAL row has a SHA-256 checksum. Recovery validates the current snapshot, falls back to a verified previous snapshot, then replays retained segments and the active tail in strict sequence order. Torn active tails are truncated to the last complete newline; corrupt committed rows fail closed.

Writers and compaction share an exclusive lock file. Appends are fsynced before acknowledgement. Snapshots are written to a same-directory temporary file, fsynced, atomically renamed, and directory-synced where supported. Rotation happens only after snapshot publication; replay ignores segment rows at or below the snapshot sequence, making a crash between publication and rotation safe.

Compaction triggers are active WAL bytes, records since snapshot, and elapsed time. Segment retention is capped by maxSegments; the durable snapshot is the recovery baseline. Metrics include append/recovery/compaction counts, rejected snapshots, rotations, sequence, active/segment/snapshot/disk bytes, retained segments, and compaction duration.

Scope: this is a reusable compaction store with its own record format. It does not silently replace the existing task ledger or admission WAL; wiring it in as an authoritative runtime store requires a separate compatibility migration and rollback gate.

## Read-only compaction preview

`previewCompact()` is a filesystem-read-only projection. It validates the current snapshot and retained segments, reads only complete active-WAL lines, and predicts retained entry count, post-compaction snapshot/segment/active bytes, total disk bytes, retained segment count, and estimated reclaimed bytes. It does not acquire or create a lock, repair a torn tail, update metrics, create temporary files, rotate segments, or modify any file. The preview is an observation rather than a reservation: concurrent writers may append after it returns. Run `compact()` only when an actual mutation is intended.
