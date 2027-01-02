# Integrity Gatekeeper — Instance 31 Evidence Review

**Repository:** `HeavenzFire/HeavenzFire`  
**Branch:** `fix/hive-orchestrator-ready`  
**Review base HEAD:** `e1eb8fc9989839680507cf7b6c1365335b31b879`  
**Review date:** 2026-12-28  
**Role:** Instance 31/48 — Integrity Gatekeeper evidence  
**Review type:** Read-only static source and provenance review  
**Disposition:** `ABSTAIN` for production certification; preserve existing safety boundaries.

## 1. Scope and evidence boundary

This review inspected the branch tip and the following files at the exact review HEAD:

- `UnifiedField/FieldCore/evidence-ledger.cjs` — blob `2822afa4573cc996c81d2b44624ed6253f57ccf2`
- `UnifiedField/FieldCore/evidence-ledger.test.cjs` — blob `2d44aba0f7b6b4d5ba81b83afce5ec665d39d1ef`
- `UnifiedField/FieldCore/ternary-policy-engine.cjs` — blob `beb3a019d1db0511e534928f5acd8c646fc97fcc`
- `UnifiedField/FieldCore/ternary-policy-engine.test.cjs` — blob `c55f72a48b40f8beb58a96594504a1fdd634992b`
- `UnifiedField/FieldCore/EVIDENCE-LEDGER.md` — blob `90c843741d179b7972b81f5f87641fff11880c05`
- `UnifiedField/FieldCore/TERNARY_POLICY.md` — blob `090a5858d27b4301837fde4524a7b3640ed7b5b9`
- `userscripts/integrity-gatekeeper/1.3.0/heavenzfire-integrity-gatekeeper.user.js` — blob `397cd52832c9d8b7d5259cb5a8c4025902203107`
- `tests/integrity-gatekeeper/1.3.0/run-playwright.mjs` — blob `e4f77e5ae68ed4252c10bc21a244b1bc53c474e9`
- `docs/security/integrity-gatekeeper-v1.3.0-verification.md` — blob `0a6f1fa32e42fc35a40e228d191c42a947309e59`

The review is source inspection only. No local tests were run: the available local checkout was on a different branch with 27 pre-existing dirty paths, and was not modified. The GitHub Actions workflow-run lookup for this exact HEAD returned no push or pull-request runs; the combined status endpoint returned no status contexts. Therefore test counts for this HEAD are **NOT RUN / NOT EXPOSED**, not passing.

## 2. Positive controls observed

1. The evidence ledger uses a deterministic JSON payload and SHA-256 predecessor chain; it validates schema, sequence, previous hash, canonical event fields, and entry digest.
2. Input validation bounds key text fields, validates timestamps and artifact digest format, and rejects non-HTTP(S) source URLs and embedded URL credentials.
3. The ledger documentation explicitly says tamper-evident, not tamper-proof; identifies the single-writer assumption; and recommends independent head-hash anchoring.
4. The ternary evaluator is deterministic and side-effect-free. Explicit deny precedes allow; non-allowlisted actions deny; failed evidence denies; missing/incomplete evidence abstains; required approval must match task ID and action.
5. The policy documentation correctly states that the evaluator is not wired into task dispatch and that callers must validate evidence provenance and enforce decisions at the execution boundary.
6. The Gatekeeper userscript explicitly describes itself as a privacy control, not a security boundary, and documents same-origin, cross-origin, worker, CSS, browser-native networking, and execution-order limitations.
7. The Playwright runner labels its network boundary as route-interception-only and sets zero-telemetry proof to NOT_ESTABLISHED. This is appropriately narrower than a production network-enforcement claim.

## 3. Findings and required controls

### IG31-01 — Ledger head rollback is not independently detectable
**Severity:** High for audit-grade use; known architectural limitation.

A valid prefix of a hash chain remains internally valid if later entries are removed. The verifier has no independently trusted expected sequence/head input. The ledger documentation already identifies independent head anchoring as the stronger control.

**Required evidence:** periodically signed or externally anchored head records; verification against the trusted anchor; tests for truncation, prefix rollback, replacement, and anchor mismatch.

### IG31-02 — Append is single-writer only
**Severity:** High if multiple writers are possible; documented limitation.

The implementation verifies the current file and then appends in separate synchronous operations. There is no inter-process lock or transactional compare-and-append. Concurrent writers can observe the same prior sequence/head and race.

**Required evidence:** enforce and test a single-writer lease/lock, or use transactional storage with unique sequence/head constraints. Include concurrent-process and crash-recovery tests. Do not represent current code as multi-writer safe.

### IG31-03 — Hash chain does not authenticate authorship
**Severity:** High where actor attribution or non-repudiation is required.

SHA-256 detects changes relative to a trusted head but does not prove who created an entry. The actor field is ordinary event data, not a verified identity. The current module does not sign entries.

**Required evidence:** authenticated actor identity and key-bound signatures or attestations; key rotation/revocation policy; verifier tests for invalid signatures, wrong signer, revoked key, and key substitution.

### IG31-04 — Evidence references are syntactic, not independently resolved
**Severity:** High at a decision/execution boundary.

The ternary evaluator accepts a nonempty array of strings as verified evidence references. It does not resolve those references, verify their digests, validate issuer identity, freshness, scope, or whether the evidence supports the action. Its documentation correctly delegates this responsibility to callers.

**Required evidence:** a separate evidence resolver/verifier that binds reference, immutable artifact digest, issuer, observed time, scope, and verification result to the exact task/action. Until integrated and independently tested, evidence status supplied to this evaluator must not be treated as self-authenticating.

### IG31-05 — Approval lifecycle is outside the pure evaluator
**Severity:** High for protected writes or external effects.

The evaluator checks approval status and, when required, task/action equality. It does not implement expiry, one-time nonce consumption, revocation, durable replay prevention, or trusted signature verification. This is consistent with its pure-module contract, but leaves a mandatory integration gate.

**Required evidence:** a trusted approval verifier and durable one-time consumption store. Test expiry, replay, concurrent consumption, revocation, malformed signatures, wrong task/action/payload hash, restart, and clock anomalies.

### IG31-06 — Decision enforcement at every execution caller is unproven
**Severity:** Critical blocker for enabling autonomous execution.

The policy documentation says the evaluator is not wired into dispatch. A correct pure evaluator cannot protect a caller that bypasses it or treats ABSTAIN as ALLOW.

**Required evidence:** enumerate every execution-capable caller; enforce a shared authorization boundary; test direct-call bypasses, missing verifier, verifier timeout, stale evidence, malformed decision, and owner-controlled emergency stop. Default to ABSTAIN when enforcement cannot be established.

### IG31-07 — Browser Gatekeeper remains a page-realm privacy aid
**Severity:** High if interpreted as browser-wide enforcement; documented limitation.

The userscript cannot comprehensively control browser-native networking, cross-origin frame internals, worker-internal requests, CSS URL fetches, or code that runs before its hooks. The current Playwright runner uses route interception and explicitly does not establish zero-telemetry proof.

**Required evidence:** keep claims limited to measured page-realm behavior; independently test the supported userscript manager/browser execution world and live application compatibility. Use browser-level controls on an owned configuration when network enforcement is required.

### IG31-08 — Ledger parser silently discards blank lines
**Severity:** Low; hardening opportunity.

The verifier filters empty lines before sequence validation. This makes whitespace-only lines invisible to the chain parser rather than rejecting non-canonical ledger framing.

**Required evidence:** decide and document whether blank records are forbidden; if forbidden, reject them and add empty-line, trailing-line, CRLF, and partial-write fixtures.

## 4. CI and provenance status at review HEAD

- Branch: `fix/hive-orchestrator-ready`
- Review HEAD: `e1eb8fc9989839680507cf7b6c1365335b31b879`
- Commit signature: GitHub reports `verified=false`, reason `unsigned`.
- Combined status contexts at HEAD: 0 returned.
- Push workflow runs for HEAD: 0 returned.
- Pull-request workflow runs for HEAD: 0 returned.
- Branch protection: disabled at inspection time.
- Local runtime integrity endpoint: verified true, sequence 12550, head hash `e50a2fbeb324ce1c2cf9d9da8a16904a205f1ef79779dcc71076b321d5099139`. This is local runtime evidence only; it is not cryptographically linked to the GitHub commit or the branch evidence ledger.

A separate historical Gatekeeper v1.3.0 measurement records 24/24 Chromium harness checks and a successful kill-switch check on commit `0c6e6ef5662afe72ea3999f128f2729d28c61d76`, workflow run `49412982703`, on branch `feat/integrity-gatekeeper-v1.3.0`. It is not CI evidence for this review HEAD and does not establish target-browser compatibility or zero telemetry.

## 5. Ternary disposition

| Gate | Decision | Reason |
|---|---:|---|
| Source inspection | +1 | Files and stated limitations were inspectable at the recorded HEAD. |
| Current-HEAD CI verification | 0 | No run/status contexts were returned for this exact HEAD. |
| Ledger multi-writer safety | 0 | Single-writer limitation; no concurrency proof. |
| Ledger authenticity / rollback resistance | 0 | No signed entries or independent anchor verification in this module. |
| Evidence-reference authenticity | 0 | Reference resolution and issuer verification are external responsibilities. |
| Approval lifecycle | 0 | Expiry, nonce, replay, revocation, and signature verification not established here. |
| Autonomous execution certification | -1 | Dispatch integration and complete caller enforcement are explicitly unproven. |
| Enterprise production readiness | 0 | Insufficient end-to-end, deployment, security, recovery, and independent verification evidence. |

**Overall:** `ABSTAIN (0)` from production certification. Do not weaken gates to obtain green CI. Keep proposal/review separate from execution. Do not infer another workstream's completion from this review.

## 6. Next evidence sequence

1. Add a signed, independently anchored evidence-head format and rollback tests.
2. Enforce single-writer semantics or transactional append; prove concurrent and crash behavior.
3. Add authenticated actor attestations and key lifecycle tests.
4. Implement evidence-reference resolution against immutable artifacts and task/action scope.
5. Implement trusted approval verification with expiry, nonce, revocation, and durable replay prevention.
6. Wire the evaluator through every execution caller; test bypasses and fail-closed behavior.
7. Run exact-HEAD CI and retain workflow/job/step evidence; independently verify the resulting commit SHA.
8. Obtain a separate reviewer sign-off before any production-readiness claim.

This report records a bounded static review, not a security certification, deployment approval, or completion claim for the other 47 workstreams.


---

## 7. Continued engineering pass — 2026-12-28

**Verified branch:** `fix/hive-orchestrator-ready`  
**Starting review HEAD:** `1c793926fe76b587636ccaf2763fff6d38ec147f`  
**Scope:** signed evidence anchors, durable replay controls, and Gatekeeper network-boundary evidence.

### 7.1 Signed evidence anchor implementation

Added `UnifiedField/FieldCore/signed-evidence-anchor.cjs` (blob `fb3549afb22ff519560afec9364e26f2af2da482`) and `signed-evidence-anchor.test.cjs` (blob `132abd018ce438b4e9468b737aa86bd3f6a28719`).

The signed payload binds repository, branch, exact commit SHA, ledger sequence, ledger head hash, the exact ledger-head artifact ID, manifest digest, signer ID, issue time, and predecessor anchor hash. The signer uses Ed25519 and derives a public-key fingerprint from the SPKI DER key. Both signing and verification check that the Merkle manifest contains the named ledger-head artifact with the exact expected digest.

The verifier now requires the caller to provide all trust context: public key, manifest, expected repository, expected branch, expected commit SHA, minimum ledger sequence, and expected previous-anchor hash (explicit null for genesis). Missing trust context is rejected. This prevents the API from silently treating an untrusted envelope as the latest checkpoint.

**Residual trust requirement:** the minimum sequence and previous-anchor hash must come from a separately protected monotonic source, not from the repository/ledger/backup being verified. The module does not itself operate that external trust store, perform key enrollment/rotation/revocation, or prove human identity. It also does not independently replay the full ledger to prove that the supplied head hash is the current on-disk ledger head; the caller must verify the ledger and its manifest before signing and during verification.

### 7.2 Durable replay protection

Updated `pediatric-oncology-fund/sqlite_nonce_store.py` (blob `8a2e7e4333ae969070dd8173b3ea127da7ba502c`):

- Explicit `PRAGMA synchronous=FULL` is now applied to every database connection, not only initialization.
- Connection cleanup is explicit for initialization and reads.
- Added a concurrent-connection test with twelve contenders for one nonce; expected outcome is exactly one accepted claim.
- Existing tests cover restart persistence, cross-scope replay rejection, all-or-nothing batches, duplicate batch values, expiry, timezone awareness, and empty batches.

Updated `UnifiedField/FieldCore/ed25519-approval-broker.test.cjs` (blob `1591580a66dcc5f9b416edb9467c9640fc7b300b`) with sixteen concurrent verification attempts against the exclusive file-marker claim; expected outcome is exactly one success and fifteen replay rejections.

**Important separation:** the Ed25519 broker's per-service file-marker store and the Python SQLite nonce store are separate implementations. The broker's marker uses exclusive file creation and file fsync; the SQLite store uses transactional uniqueness and WAL. They are not a shared global replay authority. Per-service replay stores are not sufficient for multiple replicas of one logical service. Distributed execution requires a shared transactional nonce authority or equivalent consensus-backed single-use claim. The approval-to-task-intent transition also remains non-atomic: a crash after nonce consumption can burn an approval before intent persistence. This is fail-closed against duplicate use but not a complete exactly-once execution protocol.

### 7.3 Gatekeeper network-boundary evidence

Reviewed the existing v1.3.0 userscript (blob `397cd52832c9d8b7d5259cb5a8c4025902203107`) and Playwright runner (blob `e4f77e5ae68ed4252c10bc21a244b1bc53c474e9`).

The runner deliberately labels its boundary `PLAYWRIGHT_ROUTE_INTERCEPTION_ONLY` and `zeroTelemetryProof: NOT_ESTABLISHED`. It tests that disabling enforcement permits a mocked request to reach the Playwright route, and re-enabling enforcement returns the synthetic 204 before another route hit. This is evidence of the page-realm wrapper/kill-switch path under the local Chromium harness. It is not packet-level evidence, browser-wide network enforcement, or proof of zero telemetry.

Historical measured evidence remains limited to run `49412982703` on commit `0c6e6ef5662afe72ea3999f128f2729d28c61d76`: 24/24 harness assertions, kill switch PASS, zero console errors and zero uncaught page errors. That run did not exercise a cross-origin fixture and does not establish target browser-manager behavior or live application compatibility.

### 7.4 New CI workflow and exact evidence state

Added `.github/workflows/instance31-integrity-evidence.yml` (blob `8e163b42ab8beaf58ea44638f69983dfa46f2949`). It defines three jobs:

1. Node syntax, Merkle manifest, signed-anchor and Ed25519 approval/replay tests.
2. Python SQLite durable replay tests.
3. Chromium page-realm Gatekeeper harness and sanitized artifact upload.

The workflow has read-only repository permissions and is scoped to `fix/hive-orchestrator-ready`. The first runs created during rapid sequential commits were cancelled or left queued/pending; the latest completed test result for the final exact branch HEAD has **not** been observed in this review. Do not treat a pending workflow as a pass.

### 7.5 Current environment and release disposition

- Local workstation checkout remains on `fix/e2e-local-only-20261228`, HEAD `5c4e8a5bb4be6ac42417dc1b7a94247088a96c9b`, with 27 dirty paths. No local checkout changes or test runs were made.
- Local runtime integrity verification returned `verified=true`, sequence `16036`, head `6dcf30e6466d97d0bb54df02e34079067fb3cbb87697f07f664718c16f1faa81`. This is local runtime evidence and is not linked to the GitHub branch commit or the new signed-anchor trust root.
- GitHub reports branch protection disabled for the target branch at the latest branch inspection.
- No merge to main, deployment, key provisioning, or external publication was performed.

**Updated disposition:** signed-anchor and replay-hardening code/tests are present, but exact-HEAD CI, actual Windows/NTFS crash/recovery testing, independent trust-store operation, key lifecycle governance, distributed replay authority, atomic approval-to-intent behavior, and packet-level Gatekeeper evidence remain open. Overall production certification remains **ABSTAIN (0)**.


### 7.6 Follow-up implementation refinement

After the preceding addendum, the signed-anchor module was further hardened:

- It now calls `verifyLedger(ledgerPath)` at signing and verification time.
- It rejects a missing, malformed, tampered, or mismatched ledger file, sequence, or head hash.
- The Merkle manifest must contain the exact `ledgerHeadArtifactId` whose SHA-256 equals the signed ledger head.
- The signed-anchor tests now create a real temporary evidence ledger through `appendEvidence`, sign its computed head, and prove a modified ledger file is rejected.
- Verification requires a caller-supplied trusted repository, branch, commit, minimum sequence, and predecessor hash; missing any one fails closed.
- The Gatekeeper Playwright runner now records separate booleans for the disabled request reaching the Playwright route and the re-enabled synthetic response bypassing that route. The boundary remains explicitly `PLAYWRIGHT_ROUTE_INTERCEPTION_ONLY`; this is not packet-level proof.

The latest source blobs inspected at branch HEAD `439c96b84cf53896476c9022caad9663dc3bc266` were:
- Signed anchor implementation: `3ec38e0a05ecbbf68fee6310947f140da4355909`
- Signed anchor tests: `65156e9e5be234ac65735d4a6d9977ab6103ed36`
- Gatekeeper runner: `2555cd07b5b5fc53b796073c23c3a196aa467147`

The workflow was adjusted so review-only documentation edits do not create new test runs. Exact-HEAD CI still requires a completed run and artifact read-back; queued or cancelled runs are not evidence of success.
