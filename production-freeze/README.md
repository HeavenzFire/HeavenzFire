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
