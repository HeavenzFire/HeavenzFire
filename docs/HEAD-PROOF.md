# HEAD-bound readiness proof

The `head-proof` workflow is a commit-bound acceptance run for the integrated
forked-Dot runtime and local InferenceMesh probe.

## Gates

- Launch: 256 observed forked workers process 10,000 unique Dots; all 10,000
  terminal receipts verify and exactly-once completion is true.
- Kill/restart: the worker pool reports exactly 128 injected worker kills and
  exactly 128 recoveries, zero errors, and zero stale result messages.
- Launch signatures: the aggregator independently verifies the detached
  Ed25519 summary signature and all 10,000 per-worker receipt signatures.
- Inference: a probe-only InferenceMesh health check calls loopback health
  endpoints, never invokes `infer()`, never pulls a model, and records exactly
  zero inference. Absence of a cached model is a valid fail-closed outcome.
- Commit binding: the workflow-provided SHA must equal `git rev-parse HEAD`.
- Envelope: the final HeadProofEnvelope is Ed25519-signed and verified.

Readiness is PASS only when every gate is true. Any missing artifact, mismatch,
signature failure, or unmet metric produces HOLD/nonzero workflow status.
Signatures use ephemeral run-local keys; they establish artifact integrity and
self-consistency, not a persistent external identity or trusted timestamp.
The workflow has read-only repository permissions and performs no deployment,
secret access, model pull, or paid inference.
