# Production freeze manifest

This slice records the merged Local Orchestrator work from PRs #440–#468, superseded PRs, unrelated open PRs, current CI/receipt blockers, and the release signoff checklist.

## Freeze contract

- `manifest.json` is the inventory and deterministic SHA-256 anchor. The digest is SHA-256 over canonical JSON with the `manifestSha256` property omitted.
- `freeze-guard.cjs` validates complete PR-range accounting, validates the manifest digest, and rejects every changed path not listed in `allowedChanges`.
- The GitHub Actions workflow computes the actual base-to-head changed-path set, runs the guard, runs the relevant regression suites, checks whitespace, and scans changed files for credential patterns.
- Updating the allowlist is an explicit manifest change and should receive normal review; the digest detects accidental or unreviewed content drift only when compared with the reviewed value, not by itself an identity signature.

## Current evidence boundary

PR #468 is merged at `927b1fcbd8cc8945715437ce9c7af4c72b46c790`. Its post-merge Actions runs were queued/pending at manifest creation; no successful exact-base CI result or signed green receipt is claimed. The release remains **not approved** until the checklist is completed and the exact freeze head has a verified receipt.

The listed open PRs target `main` and are separate workstreams; they are not silently included in this freeze base. The manifest records their state at the snapshot time.

## Cutover / burn-in amendment

The cutover amendment is bound to the prior manifest digest and exact freeze merge `36d16e9386e5fc56950b66de3c22db6dba7f57e8`. It adds only four cutover paths plus its amendment record to the explicit allowlist. The canonical amendment SHA-256 and updated manifest SHA-256 are checked in the regression suite. The GitHub Actions workflow emits a Sigstore-backed artifact attestation for the amendment; that signature is **pending until the workflow completes successfully**. A queued or unexecuted run is not a signed receipt.

The cutover code is adapter-driven and synthetic-test scoped. It does not perform a live production restore, sustained production load, or infrastructure rollback.

## Final cutover signoff pack

`signoff/cutover-signoff.v1.json` is a deterministic, hash-sealed, fail-closed evidence index. It records cold-boot hash, burn-in/error-budget, rollback, GO/NO-GO, full regression, secret-scan, exact-head attestation, and operator-approval gates. All execution gates remain `PENDING_CI` until exact-head hosted evidence exists; operator approval remains `NOT_APPROVED`. The pack deliberately does not claim production cutover. Its canonical digest and amendment chain are covered by `signoff.test.cjs` and the freeze workflow.

## Exact-checkout signed green receipt

The production-freeze workflow now runs the repository's Ed25519 receipt generator after the freeze/regression/secret-scan steps, independently verifies the signature, test-group totals, tamper rejection, wrong-key rejection, and signed commit/tree, then compares the receipt commit and tree to the workflow's exact checked-out HEAD. It uploads `exact-checkout-signed-green-receipt` only after all checks pass. A queued, cancelled, failed, or artifact-less run is not a receipt. The artifact proves only the exact checkout recorded in its signed payload; it does not by itself authorize production cutover.

## 10K proof disposition and operator signoff

The merged-slice inventory remains #440-#468 (26 merged, three superseded). PR #472 is a separate 10,000-item single-process logical Dots proof and inference-ledger audit. It is closed unmerged; its latest-head Actions runs are queued/pending and its artifact has not been retrieved. No measured P95, throughput, memory, or distributed-agent capacity is claimed. The fail-closed signoff pack records the exact PR head, workflow IDs, artifact status, and Zach-only evidence/approval steps.

Production remains NO-GO until exact-head CI, secret scan, artifact attestations, exact-base signed green receipt, production restore/burn-in/rollback evidence, and explicit operator approval are complete.

PR #475 has merged the exact-checkout Ed25519 signed-green-receipt generator and verifier. Its Actions runs are still queued; no receipt artifact is verified yet. The receipt must bind to the exact workflow HEAD and tree and is not production approval by itself.

The first 10K ledger/proof attempt (#472) and its rebased Dots Core lifecycle continuation (#477) are both closed unmerged because their exact-head workflows remained queued/pending. The final pack records both heads and run IDs; no measured values or artifacts are claimed. PR #478 is a separate open swarm-routing workstream on the freeze branch and must be reconciled before any later production signoff.

## Latest-head production signoff reconciliation

The latest freeze branch head is `0ee964548a31f924f7811b98112c44de8a7d44f8` after merged PRs #474 (cutover/signoff), #475 (exact-checkout receipt tooling), and #478 (offline-first routing/self-healing). These later merged workstreams are enumerated separately from the original #440-#468 freeze inventory. PR #472 and its #477 continuation are closed unmerged; their 10K artifacts and numeric measurements are not verified. Hosted workflows for #474, #475, and #478 remain queued/pending, and no exact-head signed receipt is available. The final decision remains NO-GO until CI, secret scan, attestation, receipt, environment rehearsal, and Zach approval are complete.

## Latest freeze head after dispatch-adapter merge

The latest hardbake head is `a479f518b0dbaea7dd36a35fedac0aa1e6a96e31`, after merged PR #479 (canonical manifest digest correction) and #480 (idempotency-gated dispatch adapter). Both PRs have queued hosted workflows; no regression, secret-scan, or exact-head receipt pass is verified. The dispatch adapter remains an explicit API seam and is not wired into production dispatch. The expanded signoff pack records both merges, their run IDs, the 10K proof blockers, and the Zach-only approval steps.

PR #482 corrected the canonical manifest digest and prior amendment binding after the dispatch-adapter merge. The current signoff amendment is based on exact head `1188e03298e1fa76720930c95461870fe9d3c284`. PR #482's freeze/guard and post-merge workflows remain queued/pending; no CI pass or signed receipt is claimed.
