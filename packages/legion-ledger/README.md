# Legion Swarm Ledger — heavenzfire.event.v1

**Status:** branch implementation candidate; not Muse-verified, not approved, not merged.
**Branch:** `feat/legion-swarm-ledger-event-v1`

## Protocol model

An event is an immutable envelope with schema ID, UUID, ledger ID, worker identity/address, type, UTC wall-clock observation, Lamport counter, per-ledger sequence, correlation/causation IDs, redacted payload, previous hash and SHA-256 hash. Hash input is the canonical JSON encoding of every field except `hash`; keys sort lexicographically, arrays retain order, and non-finite numbers are rejected.

### Event types

| Type | Meaning | Required payload convention |
|---|---|---|
| `worker.spawn` | Parent declares child | child_worker_id, parent_worker_id, requested_scope |
| `worker.handshake` | Protocol/capability negotiation | protocol, capabilities_digest, nonce_ref |
| `task.assign` | Assign bounded work | task_id, parent_task_id, input_ref, budget |
| `task.start` | Worker begins task | task_id |
| `task.result` | Worker publishes result pointer | task_id, result_ref, output_digest |
| `task.fail` | Worker reports failure | task_id, failure_code, retryable |
| `worker.verify` | Independent verification outcome | subject_event_id, verdict, checks, evidence_refs |
| `merge.gate` | Governance decision about target ref | target_ref, decision, policy_id, approver, evidence_refs |

Payload conventions are deliberately versioned at integration boundaries; the envelope schema is strict. Merge decisions are `deny`, `abstain`, or `allow`. An `allow` event records an approval decision only; it does not execute a Git merge. Main-branch protection and Zach's explicit approval remain outside autonomous worker authority.

## Identity and fractal addressing

- `worker_id` is a stable logical identity; `incarnation` increments on restart/replacement.
- `address` is a root-to-leaf path of typed segments, e.g. `macro:legion/cell:research/micro:planner/nano:01`.
- Segment levels must descend strictly: macro → cell → micro → nano → quantum. A worker's declared `level` must match its final address segment.
- `parent_worker_id` is null only for a root. Spawn records must be checked by the projection/integration layer to prove parent-child consistency.
- `capabilities_digest` commits to a canonical capability manifest. It is not itself a grant of authority.
- Child workers inherit lineage and may receive narrower capabilities/budgets; never infer permissions from address or name.

## Ordering and clock rules

1. `occurred_at` is UTC ISO-8601 informational wall time; it is not the ordering authority.
2. `clock.sequence` is contiguous and strictly increasing within one ledger.
3. `clock.lamport` strictly increases within the serialized ledger writer.
4. `clock.writer_id` identifies the append writer, not a trusted principal.
5. `prev_hash` is `GENESIS` for the first event, otherwise the prior accepted event hash.
6. A single-writer queue is used per IndexedDB instance. Cross-tab/multi-process writers must coordinate via a Web Lock or server lease; stale-head compare-and-swap rejects races. Never silently fork/overwrite a ledger.
7. Merging independent ledgers requires a separately specified multi-ledger reconciliation protocol; do not concatenate branches and pretend they have a single valid chain.

## Replay and projections

Verify the complete chain before trusting a projection. `projectLedger(events)` is a pure reducer; replay from genesis produces worker/task/verification/merge-gate views. Projections are disposable caches, never the source of truth. Rebuild after import or schema migration. Unknown schema versions fail closed.

## Storage, export and import

- Browser storage: IndexedDB stores immutable event records and a separate head record. Append atomically checks the observed head in a read-write transaction.
- Storage is local to the browser profile and subject to browser quota/eviction; export backups are required. IndexedDB is not encrypted storage.
- Export: UTF-8 JSON Lines, one canonical event per line. Preserve order and hashes.
- Import: parse, validate envelope, verify sequence/previous hash/content hash/duplicate IDs, then accept. Reject the whole import on any failure. Never auto-merge imported history into a live chain.
- For durable cross-device replication, add an authenticated sync service with signed writer identities and explicit conflict handling; this v1 local module does not claim that capability.

## Redaction and trust boundaries

The library recursively redacts common secret-bearing key names before hashing/appending. This is defense in depth, not a DLP guarantee: redact credentials, personal data and confidential content before constructing payloads; prefer opaque evidence references plus content digests. Never store raw tokens, cookies, private keys, session headers, or full prompt transcripts. Hash chains detect modification relative to a trusted head; they do not authenticate the author or prevent an attacker who can rewrite the entire chain. Use ML-DSA-65 signed checkpoints and externally anchored checkpoints for stronger custody. The branch extension in `src/secure-ledger.mjs` supplies a Node/OpenSSL ML-DSA-65 provider and fails closed if the runtime cannot supply ML-DSA-65 keys.

## Integration contracts

- **Sophia service worker:** emit lifecycle/task events through a narrow message adapter. Do not intercept or log arbitrary page traffic. SW updates should include build/version identity; do not assume a service worker can register on third-party origins.
- **Gatekeeper diagnostics:** emit diagnostic codes, policy version, decision and evidence references. Keep secrets and raw browser storage out of payloads. A gatekeeper verdict is evidence, not merge authorization.
- **OASIS:** consume projections for worker/task status and evidence navigation. OASIS must show verification status separately from result status and show merge gate state separately from GitHub branch state.
- **GitHub:** record branch/ref and commit SHA as evidence metadata. Ledger `merge.gate` never calls merge APIs.

## Test and verification

Run from repository root with Node.js 20+:

```sh
node --test packages/legion-ledger/test/ledger.test.js
```

The test suite covers canonicalization, append/hash verification, replay, JSONL round-trip, tamper detection, reordering, duplicate IDs, recursive secret-key redaction and malformed fractal addresses. Browser IndexedDB transaction behavior still requires browser integration tests (Chromium + Firefox), multi-tab race tests and quota/eviction tests.

## Muse verification checklist

- [ ] Validate JSON Schema against Draft 2020-12 implementation.
- [ ] Confirm all eight event types and conditional merge-gate payload.
- [ ] Confirm worker address level ordering and parent-child spawn lineage.
- [ ] Independently reproduce canonical JSON and SHA-256 hashes.
- [ ] Mutate every envelope field and confirm verification fails.
- [ ] Test missing, duplicate, reordered, truncated and cross-ledger events.
- [ ] Test concurrent tabs; stale append must fail without overwriting head.
- [ ] Test crash between event/head writes; transaction must be atomic.
- [ ] Test import rejects entire bundle on one invalid line.
- [ ] Test secret redaction with nested token/password/cookie/private-key fixtures.
- [ ] Verify export contains no secret fixture values.
- [ ] Test projection replay determinism from clean state.
- [ ] Verify Sophia, Gatekeeper and OASIS adapters do not log raw secrets.
- [ ] Confirm merge.gate never invokes GitHub merge and cannot override protected main.
- [ ] Run Node tests plus Chromium/Firefox integration tests; attach raw logs and commit SHA.
- [ ] Record findings as PASS / FAIL / BLOCKED with reproducible evidence; do not mark unrun tests as passed.

## Evidence naming

Use `evidence/W2-5-legion-ledger/`:
- `W2-5-schema-validation.json`
- `W2-5-node-test.tap`
- `W2-5-browser-indexeddb-chromium.json`
- `W2-5-browser-indexeddb-firefox.json`
- `W2-5-multitab-race.json`
- `W2-5-import-export-roundtrip.json`
- `W2-5-secret-redaction-scan.json`
- `W2-5-muse-verification.md`

Evidence must include UTC timestamp, branch, commit SHA, tool/runtime versions, command, exit code, artifact digest and reviewer. Do not fabricate test results. This GPT-authored branch contribution has not been executed in Muse.

## Files

- `schema/heavenzfire.event.v1.schema.json` — canonical event envelope schema.
- `src/ledger.js` — canonicalization, hashing, validation, redaction, replay, JSONL and IndexedDB append.
- `test/ledger.test.js` — Node built-in test suite.


## W6-11 durable ledger hybrid extension

The additive `src/secure-ledger.mjs` module provides:
- An fsync-backed JSONL append journal guarded by an exclusive single-writer lock.
- Strict full-chain replay and rejection of incomplete final records.
- ML-DSA-65 checkpoint signing and verification through Node/OpenSSL KeyObjects; no classical fallback.
- A local offline anchor journal and an adapter boundary for later external publication.
- Detection of anchor fork, remote-ahead rollback, and unanchored local progress.

Run both the base protocol and durable extension tests from the repository root:

```sh
node --test packages/legion-ledger/test/ledger.test.js packages/legion-ledger/test/secure-ledger.test.mjs
```

Production key custody, a separately operated external anchoring service, cross-device synchronization, and multi-host consensus remain integration work. A successful unit test does not establish those deployments.
