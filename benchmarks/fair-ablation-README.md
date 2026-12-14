# Fair competitive benchmark and ablation suite

This suite compares four implementations on identical deterministic task streams:

1. `baseline`: recompute both DAG nodes; no SoA and no cache.
2. `soa`: baseline computation plus typed-array SoA writes.
3. `memo`: exact revocation lookup plus content-keyed DAG memoization.
4. `combined`: Bloom candidate filter with exact Set confirmation, SoA writes, and memoization.

Every variant runs the same ternary admission function and exact revocation decision. A result is emitted only for ALLOW. The benchmark aborts on semantic mismatch.

## Run

```sh
node benchmarks/benchmark-fair-ablation.cjs --tasks 20000 --rounds 8 --trials 3 --unique-dags 20,200,2000,20000
```

Use the same Node version, machine, power mode, and task stream when comparing results. The suite reports batch throughput and sampled per-task execution durations separately. Sampled timings are diagnostic; batch timing is the primary performance measure.

## Interpretation and limits

- This is an internal ablation benchmark, not yet a world-baseline comparison.
- It isolates the contribution of SoA and memoization; the combined path is not assumed to win.
- The generated DAG workload uses SHA-256 as deterministic synthetic work. It does not represent every production workload.
- No power measurement is made. CPU time, energy/task, and thermal behavior need target-hardware instrumentation.
- No native C/C++ or third-party production scheduler is included yet. Those must be added as separate implementations with equivalent semantics before making external comparative claims.
- Cache memory growth is not bounded in this prototype; do not interpret results as production suitability.
