# Post-merge canary and rollback guard

This package provides an adapter-driven post-merge release gate. It does not deploy, alter a production service, or rewrite Git refs by itself. The host must supply the actual snapshot, health, error-budget, promotion, and commit-rollback adapters.

## Contract

1. Capture a known-good state snapshot and canonical SHA-256 state hash.
2. Run smoke checks, health checks, and the configured remaining-error-budget threshold.
3. Promote only when all three checks pass.
4. Otherwise restore the captured snapshot, verify the exact state hash, and invoke rollback to the previous known-good commit.
5. Emit a deterministic, sequence-numbered audit event stream and a canary report.

A restore hash mismatch fails closed and blocks commit rollback from being reported as successful. The adapter's `rollbackCommit` must implement a protected deployment rollback (or equivalent safe pointer switch); this library never force-pushes or mutates repository history.

## Run

```sh
node --test UnifiedField/LocalOrchestrator/post-merge-canary/canary.test.cjs
```

The GitHub Actions workflow runs on pushes to `hardbake/local-orchestrator-dots` after merge and on manual dispatch. The workflow proves the deterministic simulation and secret-pattern scan; it is not a live production canary. A deployment adapter and environment-level health/error-budget telemetry remain required for live promotion/rollback.
