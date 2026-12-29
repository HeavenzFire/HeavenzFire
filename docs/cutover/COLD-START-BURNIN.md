# Cold-start cutover and burn-in

This slice supplies a deterministic, adapter-driven recovery proof. It does not start production services or perform a live cutover.

## Cold-start proof
1. Capture a versioned snapshot with a monotonically increasing sequence and SHA-256 digest.
2. Replay WAL entries strictly in sequence; each entry binds to the prior digest.
3. Apply events through the caller-provided deterministic reducer.
4. Compare the resulting `bootHash` across independent cold starts. Any mismatch is a hard NO-GO.

The reducer must be pure: no wall-clock reads, random values, network calls, or external mutable state. Snapshot/WAL bytes must be obtained from the same immutable cutover capture.

## Cutover checklist
- [ ] Snapshot digest verified against the captured artifact.
- [ ] WAL chain and sequence continuity verified through the captured head.
- [ ] Two independent cold starts produce the same boot hash.
- [ ] Error-budget threshold and minimum sample count are frozen before the run.
- [ ] Rollback target, operator, and restore evidence are ready.
- [ ] Explicit operator approval recorded.

The library treats every checklist item as required. Approval is an input gate, never inferred.

## Sustained burn-in
Run `runBurnIn` against a bounded adapter for the declared duration. Set `maxErrorRate` and `minSamples` before execution. Each operation success/failure counts once; thrown operations count as errors. If the budget fails, the supplied rollback callback is invoked before returning NO_GO. A callback result is evidence supplied by the adapter, not proof that an external rollback completed unless independently verified.

## Go/no-go
`createGoNoGo` is a pure deterministic gate over the cold-boot proof, burn-in result, and all required checklist flags. Missing evidence fails closed. Preserve the returned report with the exact snapshot/WAL identifiers and run metadata in the deployment system's evidence store.

## Limits
Tests use synthetic state and an injected clock/operation. They do not establish production load capacity, real storage durability, infrastructure rollback, or service availability. No inference, capital, secret, or deployment action is performed by this module.
