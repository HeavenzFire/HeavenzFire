# Production readiness aggregator

Run from the repository root with Node.js 22:

`node --test tools/readiness/aggregate.test.cjs`
`node tools/readiness/aggregate.cjs . artifacts/production-readiness`

The deterministic aggregator pins proof/source Git blob IDs, verifies detached Ed25519 signatures for PR683–685, and emits a detached Ed25519-signed readiness manifest. Its signing key is generated in memory and never persisted.

## Hosted evidence snapshot (2026-12-29)

- Hosted launch run **52527517835**: SUCCESS on commit `4e38131166666c4699fbf701e2b31ee4fa8449bf`. Artifact **18178141543**, SHA-256 `f7e2ecada28495496f1787e54ba0abd22be4caaa27e74dfb56fc640cb42334ee`; 10,000 Dots, 30,000 votes, zero errors. The downloaded ZIP digest matches GitHub's artifact digest; the receipt SHA-256 and detached Ed25519 signature verify independently; all 10,000 hash-chain links recompute, and the 10,000-entry registry plus Dot IDs are unique. This PASS is historical and does not qualify the later current HEAD.
- Current application HEAD at collection: `7d0db2b860dd41d6ae4ff534c893cdbeff4da51e` (PR705 merge). Current-head hosted launch gate remains HOLD pending a new hosted proof.
- Inference is HOLD: the hosted receipt records zero model inference events and reports Ollama unavailable. InferenceMesh PR703 is merged; its hosted verification run **52600923071** is queued.
- Exact production-entrypoint kill/restart run **52600923112** is pending. Earlier run **52589240761** remains queued; neither is a PASS.
- Cascade run **52151447337** retains 70 artifacts across six waves. Wave 1 has 10/20 jobs successful and 10 queued; cascade remains HOLD.
- InferenceMesh PR703 merged into `hardbake/local-orchestrator-dots` as `337ff7170d734e3a5efe65bc253ea62022d145a2`.

PR679/684 are sandbox or reconstructed capacity evidence; PR680 is pool-module evidence; PR689 is explicitly independent-equivalent and did not execute the production launch-10k entrypoint. PR685 is a signed fail-closed probe with zero inference events because Ollama was unavailable. These do not satisfy successful inference or exact production-entrypoint SIGKILL/restart gates. Overall verdict remains HOLD until every gate has verifiable PASS evidence. No main changes, secrets, model pulls, dispatch, or spend.
