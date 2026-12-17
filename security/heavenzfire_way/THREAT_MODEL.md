# HeavenzFire Way threat model

## Assets
Authorization authority; user consent; identity/trust roots; evidence, hashes, nonces and checkpoints; personal data; worker queues; outbox commands; industry adapter permissions; local runtime availability.

## Attacker capabilities
Prompt/tool injection; forged or stale messages; replay and sequence reordering; payload mutation; malicious industry packs; confused-deputy requests; malformed schemas; verifier exceptions/timeouts; database tampering/rollback; service-worker termination; compromised content scripts; concurrent duplicate dispatch; attempts to coerce abstain into allow.

## Entry points
Browser page/content script, extension runtime messages, coordinator API, MCP/plugin adapters, local UI/API, CLI policy inputs, worker queues, industry packs, OS/network adapters.

## TCB and assumptions
Browser extension runtime and IndexedDB; Python runtime; SQLite/filesystem durability; independent attestation verifier; external monotonic checkpoint; caller enforcement; OS sandbox and downstream idempotency. Production attestation and checkpoint implementations are not included. A browser or host compromise defeats assumptions.

## Abuse cases and controls
- Missing/conflicting proof -> ABSTAIN.
- Verified tampering/replay -> DENY.
- Verifier absent/error/timeout or malformed output -> ABSTAIN.
- Worker restart -> replay state reloads from IndexedDB; storage failure -> ABSTAIN.
- Ledger rollback -> compare external checkpoint; mismatch -> fail closed.
- Confused deputy -> bind subject/action and sender provenance.
- TOCTOU -> outbox stores evidence/decision hashes; downstream effect still needs idempotent transactional adapter.
- Permission escalation -> no all-URLs or host permissions, no remote code.
- Telemetry -> no network APIs in extension package; offline by default.
