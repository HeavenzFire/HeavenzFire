# Competitive worker-thread baseline

This benchmark adds an end-to-end Node.js worker_threads baseline to the deterministic DAG prototype.

It compares:
- sequential baseline recomputation;
- the current sequential memoized/Bloom/SoA optimized path;
- 1-, 2-, and 4-worker baseline recomputation.

All paths receive the same deterministic task stream, policy, and revocation set. Every result is compared against the sequential baseline before timing is accepted. Worker measurements include worker startup, task structured-clone transfer, execution, and result transfer; this is an end-to-end scheduling cost rather than a kernel-only comparison.

Run:

```sh
node benchmarks/benchmark-worker-baselines.cjs --tasks 20000 --rounds 8 --trials 3 --unique-dags 20,2000,20000 --workers 1,2,4
```

Interpretation:
- Compare only on the same runner, Node version, workload, and trial configuration.
- This measures a built-in Node worker-thread baseline, not a third-party production queue.
- It is CPU-bound synthetic SHA-256 DAG work, not a claim about all application workloads.
- No power measurement is made; energy/task requires target-device instrumentation.
- The memoized path has an unbounded in-memory cache and remains a prototype.
- No variant may bypass ternary admission or exact revocation confirmation.
