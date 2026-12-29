# Production readiness aggregator

Run from the repository root with Node.js 22:

`node --test tools/readiness/aggregate.test.cjs`
`node tools/readiness/aggregate.cjs . artifacts/production-readiness`

The deterministic aggregator pins proof/source Git blob IDs, verifies detached Ed25519 signatures for PR683–685, and emits a detached Ed25519-signed readiness manifest. Its signing key is generated in memory and never persisted.

The collected hosted runs 52583352747 (runner), 52527517835 (launch-10k), and 52151447337 (Dots Cascade) were queued when inspected. The cascade run had 60 retained shard artifacts but 20 jobs still queued. PR690 supervisor validation reported 5 passed, 0 failed, 1 skipped, and 2 syntax checks passed.

PR679/684 are sandbox or reconstructed capacity evidence; PR680 is pool-module evidence; PR689 is explicitly independent-equivalent and did not execute the production launch-10k entrypoint. PR685 is a signed fail-closed probe with zero inference events because Ollama was unavailable. These do not satisfy hosted runner, successful inference, or exact production-entrypoint SIGKILL/restart gates. Overall verdict remains HOLD until every gate has verifiable PASS evidence. No main changes, secrets, model pulls, dispatch, or spend.
