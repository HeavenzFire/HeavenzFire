# W2 — deterministic orchestrator RNG and logical-time contract

## Scope and evidence boundary

This change adds a deterministic scheduling/replay kernel for logical worker slots. It is not a claim that 1,000 autonomous model processes are deployed. The kernel is a reference scheduler and scale harness; production integration remains bounded by the existing worker registry and transport.

## RNG contract

- Algorithm identifier: `xoshiro128**-sha256-seed-v1`.
- Seed input is mandatory: an unsigned 32-bit integer, including zero. No default seed, `Math.random`, wall-clock seed, or hidden entropy.
- State is initialized from SHA-256 over the domain-separated UTF-8 seed representation. The algorithm and domain are versioned.
- `nextInt(n)` uses rejection sampling to avoid modulo bias.
- A seed registry permits idempotent reservation by the same run and rejects reuse by another run. A run ID cannot silently change its seed.
- Seeds are reproducibility inputs, not secrets. Never use this PRNG for keys, signatures, nonces, bearer tokens, or lease capability tokens.

## Logical time and scheduling

- The logical clock is monotonic and integer-valued. It cannot move backwards.
- Lease deadlines are absolute logical ticks. Expiry occurs when `expiresAt <= now()`; no timer, sleep, or host wall clock is involved in the reference scheduler.
- Task selection is deterministic: priority descending, enqueue tick ascending, seeded tie-break, then bytewise task ID.
- Expiry events are emitted in bytewise task-ID order.
- Trace serialization uses fixed event/property order. Same run ID, seed, and ordered input operations produce byte-identical trace bytes.

## Existing registry migration / compatibility

The existing `UnifiedField/LocalOrchestrator/worker-lease-registry.cjs` already accepts injected `now` and `randomToken` functions. Keep the default production `randomToken` backed by `crypto.randomBytes`: it is an authentication capability, not scheduling randomness. The registry's local filesystem lock also uses cryptographic UUIDs; those values are not scheduler decisions and must not be replaced by the seeded PRNG.

For deterministic registry tests or replay fixtures, inject the logical clock with `clock` (the registry calls `clock.now()` for timestamps and lease comparisons) and inject a deterministic test-only `randomToken` fixture. Event IDs are now derived from schema, sequence, prior event hash, event type, and payload; event schema v1 is unchanged. Never configure deterministic lease tokens in production. Existing callers that omit these injections retain their wall-clock and cryptographic-token behavior. Existing event schema v1 remains unchanged.

## Verification

Run:

```sh
node --test UnifiedField/LocalOrchestrator/deterministic-runtime.test.cjs UnifiedField/LocalOrchestrator/worker-lease-determinism.test.cjs
node UnifiedField/LocalOrchestrator/deterministic-runtime-benchmark.cjs
```

The benchmark runs 10 and 100 logical workers against 10,000 tasks. Results are host-specific microbenchmark measurements; they do not measure provider latency, network, durable filesystem I/O, or multi-host contention.

## Remaining integration gates

- The existing durable registry remains single-host filesystem coordination, not a distributed database.
- A production adapter must explicitly persist run ID, seed, algorithm ID, logical tick, task ordering, and dependency/input digests.
- Remote runners still require authenticated transport, fencing generations, durable shared coordination, quota limits, and independent recovery tests.
- Model output remains nondeterministic unless the provider, model artifact, decoding settings, and tool outputs are pinned and replayable.
