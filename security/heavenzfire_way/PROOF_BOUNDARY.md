# HeavenzFire Way proof boundary

## Built in this branch
- Texas-first pediatric FAP lane records the 2026-12-17 decision; sponsor diligence and sponsor packet are explicitly DRAFT / NOT SENT. No sponsor, hospital, or third party has been contacted.
- Pediatric workflow abstains unless FAP is verified exhausted or finally ineligible, eligibility/clinical review/guardian consent are verified, evidence is fresh and conflict-free, and an injected attestation verifier returns literal `True`. The pediatric ledger re-evaluates decisions using its own injected verifier before recording an ALLOW.
- Pediatric ledger has a SHA-256 chain, independent recomputation, local nonce/sequence replay checks, and restart reconstruction. It has no independently held production rollback checkpoint.
- Payment is hard-coded disabled; the payment stub always raises. There are no payment rails or disbursement adapters.
- 72-hour SLA stages and escalation are a design; SLA completion itself always abstains pending a separate authorization gate.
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
Universal legacy integration; pediatric evaluator is not yet wired through the same shared `security.complete_system_proof.Gate` instance as every other lane; production trust-root provisioning/rotation/revocation; multi-host consensus; atomicity with arbitrary external effects; Chrome runtime termination/profile-restore behavior; formal verification, complete call-graph proof, penetration testing, supply-chain audit and OS/hardware compromise resistance. No complete-system proof or production-safety claim.
