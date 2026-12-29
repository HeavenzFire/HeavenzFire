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


## Signed-anchor verifier integration

The file UnifiedField/FieldCore/signed-evidence-anchor-authority.cjs now provides
verifySignedEvidenceAnchorWithAuthority. It reads the trusted head from the
checkpoint authority, supplies that head's hash as the only acceptable signed
predecessor, performs the existing Ed25519, manifest, ledger, repository, branch,
commit and timestamp checks, and only then attempts a compare-and-swap authority
advance. The authority sequence is a separate checkpoint counter; it is not
conflated with the evidence ledger's event sequence. A concurrent verifier that
read the same predecessor loses the compare-and-swap and fails closed.

createSQLiteCheckpointAuthority connects the Node verifier to
pediatric-oncology-fund/checkpoint_authority_cli.py. The bridge accepts only
current and advance, uses an argument array with shell=false, communicates over JSON
stdin/stdout, requires an absolute database path, bounds execution time, and does
not echo request contents or exception details. The authority database must be
provisioned outside the repository and outside the evidence-ledger backup/restore
domain. The CLI bridge is a same-host local adapter, not a network service or
multi-host consensus protocol.

The exact integration tests cover first-anchor genesis, replay rejection after
advancement, no advancement on invalid signature, chained second anchor, and a
real Node-to-Python-to-SQLite persistence round trip. The workflow now runs those
tests with Node 22 and Python 3.12.

Important limitations remain: the SQLite authority is only as trustworthy as its
host, filesystem, OS permissions, and independent backup/restore controls; WAL
requires all database users to be on the same host. It cannot resist an administrator
who can rewrite or restore the authority database. Key enrollment/rotation/revocation,
cross-process and Windows/NTFS crash tests, authority restore drills, and distributed
multi-host replay remain outstanding. The Node/Python bridge uses synchronous child
process execution and should be benchmarked and supervised before high-throughput
production use. No production readiness claim is made from unit tests alone.


The Python storage layer also resolves the configured authority database path and
rejects paths inside the repository (including symlink-resolved paths). On POSIX,
the database file is chmod-restricted to owner read/write (0600), and newly created
parent directories request owner-only permissions (0700). Windows requires an
explicit restrictive NTFS ACL and an ACL audit; POSIX mode bits are not treated as
a Windows security control. The Node adapter additionally rejects repository-local
paths before starting the bridge.


## Durable approval nonce integration

The Ed25519 approval broker can now use the same file-backed SQLite authority
database for global nonce consumption. Configure HF_APPROVAL_SQLITE_DATABASE with
an absolute path outside the repository; the broker then uses the narrow CLI bridge
to atomically claim each verified nonce in SQLite. The nonce primary key is global
to that database, so a replay is rejected even when it is presented to a different
service ID. The scope digest records the service, action and exact subject binding.
If the SQLite authority is unavailable, verification fails closed. The prior
per-service file-marker store remains available when the SQLite environment setting
is not configured.

The Node broker tests now include persistence across verifier recreation,
cross-service replay rejection, and environment-configured SQLite operation. The
Python SQLite tests independently cover concurrent duplicate claims and transaction
atomicity. These are two different test layers: the Node-to-Python integration is
single-host and process-invoked; the Python concurrency test uses multiple threads
and database connections.

This does not yet make nonce consumption atomic with downstream task-intent
persistence or checkpoint advancement. A process can consume an approval nonce and
then fail before persisting its task intent. This is fail-closed against reuse but
does not provide exactly-once task execution. A durable intent/outbox state machine
and crash-recovery protocol remain required. The local SQLite authority is not a
multi-host shared replay service; WAL databases must remain on one host.


## Current acceptance-test inventory

The checked-in test inventory currently includes 4 anchor-manifest tests, 12 signed
anchor tests, 7 authority integration tests, 11 Ed25519 approval broker tests, and
20 Python SQLite nonce/checkpoint tests (54 authored test cases total). This is an
inventory count only; it is not a passing-test count. Acceptance requires a completed
workflow against the exact branch commit, all required jobs green, and independent
review of the authority and recovery design.


## Ledger rollback-floor correction

The checkpoint authority's sequence field is the ledger sequence of the latest accepted
signed anchor, not an independent count of anchors. It advances strictly monotonically;
gaps are valid because many ledger events may occur between signed anchors. The Node
verification wrapper derives its minimum accepted ledger sequence as the trusted
sequence plus one, while also requiring the current trusted anchor hash as predecessor.
This blocks both replay of an old anchor and acceptance of a newly signed anchor that
points to an older ledger position. The earlier description of this value as a separate
anchor counter is superseded by this correction.
