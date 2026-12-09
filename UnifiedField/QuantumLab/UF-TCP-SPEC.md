# Unified Field Ternary Consensus Protocol (UF-TCP) — v0.3

Status: implemented as a deterministic policy module with unit tests; runtime adoption remains in progress.

## Purpose

Prevent a single model, reviewer, orchestrator, or majority vote from converting an unsupported claim into an accepted result. Use deterministic rules to combine independent evidence, explicit abstention, reproducible tests, and auditable records.

## 1. Ternary claim state

- **+1 ACCEPT**: all mandatory evidence and safety gates pass.
- **0 ABSTAIN / UNKNOWN**: evidence is missing, reviewers disagree, checks are inconclusive, or independence cannot be established.
- **-1 REJECT**: a mandatory invariant fails, a required gate fails, or a reproducible counterexample invalidates the claim.

Timeouts, missing reviewers, invalid attestations, malformed evidence, and untrusted sources MUST NOT be interpreted as +1. No automatic conversion from 0 to +1 is permitted.

## 2. Separate proposer from verifiers

For normal-risk code changes, require:
1. **Proposer**: produces a patch and a claim/evidence manifest.
2. **Independent verifier A**: checks the diff, invariants, and test evidence.
3. **Independent verifier B**: attempts falsification and independently reproduces critical tests.

A coordinator only applies the deterministic policy; it cannot overrule failed mandatory gates. Role labels are not proof of independent models or processes. Each verifier record must carry distinct non-empty `identity`, `execution_id`, and `isolation_id` fields, as well as a unique verifier `id`. These are structural attestations, not cryptographic proof of process independence. External attestation and audit controls are still required for high-assurance claims.

## 3. Deterministic decision function

Apply in order:
1. Any counterexample marked `reproduced` => **-1 REJECT**.
2. Any failed mandatory invariant => **-1 REJECT**.
3. Any failed required gate => **-1 REJECT**.
4. Missing, malformed, unresolved, stale, or unrepeatable evidence => **0 ABSTAIN**.
5. A verifier rejection without a reproduced counterexample => **0 ABSTAIN** and require a discriminating test.
6. Only when all mandatory gates pass and two structurally distinct verifiers accept the same evidence digest => **+1 ACCEPT**.

No majority vote can override a mandatory failure or missing gate. Optional advisory opinions cannot change the deterministic result. Record policy version and input-manifest hash with every decision.

## 4. Required gates

- `tests_pass`
- `security_review_pass`
- `evidence_complete`
- `reproducible`
- `fresh`

All must be explicitly true. A missing key is unknown, not false and not success.

## 5. Evidence contract

Each verifier must reference:
- immutable commit SHA and exact file paths/diff hash;
- exact commands and environment/version for tests;
- exit codes and captured outputs or durable CI links;
- expected versus observed result;
- security invariants and known limitations;
- UTC timestamp and verifier identity/process provenance.

The policy module validates the evidence digest and structural verifier fields. It does not independently fetch GitHub data, validate signatures, establish process isolation, or prove source truth.

## 6. Challenge and reconciliation

Verifiers inspect the same immutable candidate revision but produce separate reports. They must not copy one another's conclusion before completing checks. Disagreement sets state to 0 and creates a challenge record with the disputed claim, evidence on each side, and next discriminating test. After a patch, repeat verification against the new commit SHA; never reuse approval from an older revision.

## 7. Safety and authority

- Read-only inspection and isolated tests may proceed autonomously.
- Small reversible edits may proceed on a scoped branch with preserved diffs.
- Merge, deployment, deletion, credentials, privileged execution, firewall changes, network exposure, and irreversible actions require explicit human approval.
- The proposer cannot self-certify.
- If the audit log is unavailable or integrity checks fail, stop mutation and return 0.
- Prefer least privilege, loopback-only defaults, and fail-closed behavior.

## 8. Acceptance tests

The test suite covers:
1. all gates and two verifier attestations pass;
2. mandatory invariant failure rejects;
3. unknown or missing invariants abstain;
4. failed gate rejects; missing gate abstains;
5. malformed digest abstains;
6. duplicate verifier identities do not count twice;
7. verifier disagreement abstains;
8. reproduced counterexample rejects;
9. unresolved or malformed counterexample abstains;
10. proposer cannot verify own work;
11. verifier execution and isolation contexts must be distinct;
12. verifier evidence must match the reviewed digest;
13. invalid input abstains;
14. identical inputs produce identical decisions.

## 9. Current adoption boundary

The policy module and tests are deterministic and dependency-free. The GitHub Actions workflow runs the policy and LocalOrchestrator test suites on relevant pushes and pull requests. This does not yet mean every Unified Field service calls UF-TCP before marking tasks verified. That runtime integration requires the canonical task-envelope adapter and independent verifier evidence.


## 10. Cryptographic task and result attestation (v0.3)

The companion module `uf-tcp-ed25519.cjs` adds a cryptographic envelope around task execution:

1. The coordinator issues a short-lived challenge binding protocol version, task ID, canonical payload SHA-256, 96-bit random nonce, coordinator key ID, issue time, and expiry. The coordinator signs the canonical challenge with Ed25519. The challenge lifetime MUST NOT exceed 5,000 ms; verifiers MUST reject longer TTLs. The nonce MUST be generated from 12 bytes of a cryptographically secure random source.
2. A worker result binds that exact task ID, payload digest, nonce, challenge times, worker identity, worker key ID, output SHA-256, and evidence digest. The evidence digest is SHA-256 over the canonical pair of output digest and evidence. The worker signs the statement with Ed25519.
3. The verifier checks the coordinator signature and key status, challenge freshness, payload/task binding, worker key status, worker signature, output digest, and evidence digest.
4. The verifier requires an independent output-verification callback and at least two separately signed verifier attestations. Each attestation binds the task, nonce, worker, output digest, evidence digest, verifier key ID, execution ID, isolation ID, decision, and timestamp. Verifier identities, key fingerprints, executions, and isolation contexts must all be distinct. Only an explicit callback `true` plus two valid ACCEPT attestations permits ACCEPT; explicit callback `false` rejects; missing, throwing, inconclusive, or disagreeing verification abstains.
5. A replay-store adapter must atomically consume each nonce across all verifier instances, after the independent checks have passed. The included `InMemoryNonceStore` is for tests and single-process development only; it is not durable and MUST NOT be used for production or multi-process deployments.
6. The audit helpers create a hash-linked record chain. Hash chaining detects edits and reordering but does not itself provide immutable storage; production audit persistence must be append-only or externally anchored and access-controlled.

### Key custody and rotation

Private keys are never generated, stored, or committed by CI. Generate keys in a protected environment, keep coordinator and worker keys separate, restrict private-key access to the signing service, and store only public keys in the verifier keyring. Key IDs are explicit so rotation can overlap old and new public keys. Mark compromised or retired keys revoked; a revoked key cannot authenticate a challenge or result. Rotate credentials after suspected exposure. The helper's key-generation function returns PEM strings only; callers are responsible for secure custody and must not log or commit private material.

### Security limits

Ed25519 proves that a statement was signed by the holder of a trusted private key and that the signed bytes have not changed. It does not prove that a worker's computation is correct, that its process is isolated, or that two verifiers are truly independent. Those properties require independent recomputation, externally enforced isolation/attestation, and separate execution contexts. The protocol therefore never converts a valid worker signature into ACCEPT without the independent verifier.

### Adoption boundary

The v0.3 module is a tested protocol library, not yet a drop-in integration into every TCP server/client or worker runtime. The previously referenced `hive_vortex/scripts/tcp-server.mjs`, `tcp-client.mjs`, `tcp-benchmark.mjs`, `test-tcp.mjs`, and `tc-netem.sh` were not found in the inspected local checkout or the inspected GitHub branches. TCP transport wiring, mutual-TLS configuration, and real multi-host fault-injection benchmarks remain blocked until those actual transport entry points are available. No worker should be exposed externally on the strength of this library alone.
