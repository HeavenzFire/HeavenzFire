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

## Swarm advance allowlist amendment

The `swarm-advance` amendment adds the offline-first parity/routing module, its deterministic test suite, operator notes, and the Local Orchestrator CI workflow invocation. The freeze guard continues to reject all other unlisted paths. The amendment is recorded in `manifest.json`; its hosted freeze, full regression, secret-scan, and receipt gates remain pending until the exact-head workflow completes.
