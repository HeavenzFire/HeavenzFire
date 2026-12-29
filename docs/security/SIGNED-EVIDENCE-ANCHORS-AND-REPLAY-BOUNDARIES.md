# Signed evidence anchors and replay-protection boundary

**Status:** branch-only implementation and verification plan. Not a production certification.

## Signed evidence checkpoint

`signed-evidence-anchor.cjs` signs a canonical payload with Ed25519. The signed payload binds:

- repository and exact branch;
- immutable 40-character commit SHA;
- evidence-ledger sequence and SHA-256 head digest;
- SHA3-256 manifest digest from `anchor-manifest.cjs`;
- signer identifier, public-key fingerprint, issue timestamp, and previous anchor hash.

The verifier checks the signature, key fingerprint, repository/branch/commit binding, timestamp skew, ledger sequence floor, and expected predecessor hash. The signer private key is supplied by the caller and is never stored by this module.

## Critical rollback boundary

A valid old signature remains valid cryptographically. A signature alone cannot prove that it is the newest checkpoint. The verifier therefore accepts caller-held `minimumSequence` and `expectedPreviousAnchorHash` values.

Those values MUST come from a separately protected monotonic trust source (for example, a separately administered append-only store or independent offline checkpoint). Do not load the expected latest sequence only from the same repository, same mutable ledger, or same backup domain being verified; an attacker able to roll back all those objects could roll back the expectation too.

For recovery, retain at least two independently controlled checkpoint copies and document which one is authoritative. A missing, unavailable, or conflicting trusted checkpoint is ABSTAIN, not ALLOW.

## Key custody and rotation

- Generate and hold signing private keys in an operator-controlled environment; never commit keys or put them in model/agent context.
- Distribute only public keys to verifiers.
- Pin key fingerprints in the trust configuration; a key ID supplied by an envelope is not itself trust.
- Rotation requires an old-key-signed transition (or independently approved trust-store update) binding old and new key IDs, activation time, and retirement/revocation state.
- Preserve historical public keys for verification; revoke compromised keys through the independent trust source.
- A signer ID is an asserted label unless the independent key registry binds it to an authenticated operator.

## Replay protection

The Ed25519 approval broker currently claims a nonce with exclusive file creation (`wx`) and fsyncs the marker file. Its unit tests cover process recreation, exact action/subject binding, expiry, signature failure, and per-service replay isolation.

The repository also contains `pediatric-oncology-fund/sqlite_nonce_store.py`, which uses a unique nonce digest, `BEGIN IMMEDIATE`, a primary-key constraint, a transaction, WAL, and `synchronous=FULL`. Its own documentation scopes it to a protected local filesystem and requires host-specific durability/locking validation.

These are two distinct storage implementations, not one shared global replay ledger. Per-service state directories intentionally permit each service to verify the same signed envelope once. That is safe only when each service is a distinct authorization boundary and each has its own independently protected durable state. If a task can be executed through multiple replicas of the same service, they must share one transactional nonce authority or use a consensus-backed single-use claim. Do not use per-replica local marker directories for horizontally scaled execution.

Required production proof:
1. Concurrent duplicate submissions across independent processes: exactly one succeeds.
2. Restart and crash-recovery: consumed nonces remain consumed.
3. Batch atomicity: either every claim commits or none does.
4. Database backup/restore and rollback: restore cannot silently resurrect consumed approvals; use a separately anchored monotonic database generation/checkpoint.
5. Filesystem and OS validation on the actual Windows/NTFS host and any supported Linux host.
6. Durable intent transition: nonce consumption and task-intent state must be one transaction, or a recoverable idempotent protocol must prove that a crash cannot execute twice or permanently lose an approved task.

The current file-marker broker consumes before returning approval, which is fail-closed but can burn an approval if the caller crashes before recording the intent. This is safe against duplicate execution but not a complete atomic approval-to-intent transaction.

## Gatekeeper network boundary

The userscript hooks selected page-realm APIs and can return synthetic responses. Its Playwright runner uses a local Chromium harness and Playwright route interception. A 204 returned by a wrapper proves the wrapper path ran; it does not prove the browser would otherwise have transmitted no packets, nor does a Playwright route mock prove browser-wide blocking.

Current measured evidence for the historical v1.3.0 run is limited to its recorded Chromium harness. It does not establish Tampermonkey/Violentmonkey MAIN-world/document-start behavior, live chatgpt.com or muse.ai compatibility, cross-origin frame coverage, worker-internal networking, CSS URL fetches, browser-native networking, or zero telemetry.

Production privacy claims require an independently controlled network boundary (such as audited browser extension network rules or an owned proxy) plus packet-level/network-log evidence from the actual supported browser profile. Test allowed functional traffic and blocked telemetry separately. Preserve a kill switch and document every functional exemption. A userscript-only result must remain labelled page-realm best effort.

## Acceptance posture

Until the above host, concurrency, recovery, key-custody, trust-anchor, execution-boundary, and network-boundary checks are independently evidenced, the disposition remains **ABSTAIN (0)** for enterprise production readiness. No merge or deployment is authorized by this document.


## Monotonic checkpoint authority implementation

The Python SQLite nonce module now also exposes SQLiteCheckpointAuthority. It uses the
same file-backed database abstraction as the durable nonce store, WAL, synchronous=FULL,
BEGIN IMMEDIATE, and compare-and-swap against the exact expected sequence and anchor hash.
A checkpoint must advance by exactly one sequence and bind the repository, branch, commit,
signing-key fingerprint, and anchor hash. Competing writers using the same local database
must have one winner; stale predecessor attempts are rejected.

This is a local-host authority primitive, not a distributed consensus service. The database
must be provisioned outside the repository and outside the ledger/backup rollback domain,
with restrictive OS permissions and independently protected backups. SQLite cannot stop
an administrator who can rewrite or restore the authority database, and WAL is not
supported for a shared network filesystem. It does not itself verify Ed25519 signatures
or enroll/revoke keys. The caller must verify the signed anchor and all evidence first,
then advance the authority; verification must obtain its minimum sequence and predecessor
from this authority. The Node verifier/broker is not yet wired to call this Python service,
and nonce consumption is not yet atomically coupled to task-intent persistence.

Acceptance remains blocked on cross-process and Windows/NTFS crash/recovery tests,
independent restore/rollback drills, key lifecycle governance, service-level integration,
and independent review. Do not treat local-thread contention tests as multi-host proof.
