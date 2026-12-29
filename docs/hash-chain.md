# VORTEX receipt hash chain v1

Receipts are linear independently for each (repo, branch). Sequence 1 has prev_hash="GENESIS"; every later receipt points to the immediately preceding receipt_hash. A local exclusive flock protects writers; the Supabase insert_receipt transaction takes pg_advisory_xact_lock for the same logical chain.

Canonical JSON is UTF-8 JSON with recursively sorted object keys, compact separators (comma and colon), no trailing newline, and no ASCII escaping requirement. Compute receipt_hash as lowercase SHA-256 hex over the canonical receipt with receipt_hash omitted. The stored receipt includes that hash.

machine_id = SHA256("v1|<os>|<arch>|<stable_id>"), where stable_id is the first readable nonempty value from /etc/machine-id, /sys/class/dmi/id/product_uuid, otherwise "unknown". Hostname is descriptive, not part of machine_id.

A receipt is green only if all four required checks pass, git.dirty is false, the chain is valid, and timestamp_utc is no more than 300 seconds in the future. Past timestamps and offline operation are accepted when chain continuity holds. Red receipts are still written and chained. Duplicate receipt_hash inserts are idempotent; a conflicting sequence/head is HTTP 409.

Local receipts are immutable JSON files. head.json is atomically replaced; LATEST.txt names the latest receipt. Offline uploads are stored in outbox and flushed in sequence order when the edge returns. Never put Supabase service_role credentials on ZDH; edge authentication uses an environment binding only.

Repository identity is always HeavenzFire/HeavenzFire. Edge base URL: https://heavenzfire-mcp.hulszach51.workers.dev. Worker is not deployed by this branch.
