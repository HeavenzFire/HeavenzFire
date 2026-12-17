# HeavenzFire Way proof boundary

## Built in this branch
- Reference coordinator invokes the ternary proof gate and creates a durable outbox only after exact ALLOW.
- SQLite replay storage uses unique nonce/sequence constraints, BEGIN IMMEDIATE, WAL and FULL synchronous mode.
- Checkpoint interface compares/advances an independently held head; in-memory fixture is test-only.
- Life-first policy returns ternary outcomes; missing or invalid evidence abstains.
- Sophia MV3 source uses an ephemeral service worker, IndexedDB replay persistence, strict CSP, active-tab injection and no declared host permissions. A local coordinator message schema is committed, but no native-messaging host or coordinator transport is connected.
- Architecture, ADRs, threat model, industry-pack schema and static/adversarial tests. The pack schema is declarative; runtime pack validation is not implemented.

## Tested if CI confirms
Local SQLite replay, duplicate/sequence rejection, checkpoint mismatch detection, outbox one-time claim, life-first precedence, extension permission/CSP/no-network/no-remote-code audits, message schema/hash/replay helpers and restart persistence helper.

## Assumptions
Production checkpoint is independent, durable and monotonic; production attestation binds all request fields to a trusted issuer; browser/OS/runtime/storage behave as specified; downstream adapters enforce idempotency and re-check proof.

## Not proven / open
Universal legacy integration; production trust-root provisioning/rotation/revocation; multi-host consensus; atomicity with arbitrary external effects; Chrome runtime termination/profile-restore behavior; formal verification, complete call-graph proof, penetration testing, supply-chain audit and OS/hardware compromise resistance. No complete-system proof or production-safety claim.
