# Forked-pool sustained soak (sandbox-equivalent)

Run `node tools/soak/forked-pool-soak.cjs run 1|2|3` under a supervisor that starts each coordinator in its own process group, SIGKILLs the group after at least 2,000 durable receipts, and restarts it against the same `HF_SOAK_STATE` directory. Each coordinator forks 128 workers and appends idempotent per-Dot receipts.

## Recorded sandbox result
- Three sequential batches of 10,000 Dots; 30,000 unique receipts.
- Three SIGKILL/restart records.
- Stable logical pool ID and durable state namespace; physical worker processes restart after each kill.
- Zero inference, model pulls, network calls, secrets, or spend.
- Signed proof: `proof.json`, `proof.sig`, `proof.pub`; run `node tools/soak/verify-proof.cjs`.

## Acceptance boundary
This is a sandbox forked-pool-equivalent harness, **not** the production launch-10k/orchestrator entrypoint. Receipt commit inter-arrival gaps are measured, not per-task compute latency. Memory drift was not captured consistently across all three batches; the signed proof therefore reports `HOLD_MEMORY_DRIFT_NOT_MEASURED`, not PASS. The raw receipt ledger remains in the execution sandbox and is represented here by its SHA-256 digest.