# Zero-copy / Merkle memoization prototype

Experimental benchmark, not a production runtime.

## Run

    node --test benchmarks/zero-copy-engine.test.cjs
    node benchmarks/benchmark-zero-copy.cjs --tasks 100000 --uniqueDags 50 --rounds 32 --trials 5

## Safety boundaries

- Ternary admission is recomputed for every task before cache lookup.
- DENY and ABSTAIN never receive cached execution results.
- Bloom positives are confirmed against an exact revocation set; Bloom membership is never authoritative.
- The content-addressed two-node DAG reuses a normalization node by canonical-input digest and a terminal node by normalized output plus task delta. Cache keys include tenant, policy version, code version, operation/node, and input digest.
- Outputs are compared against a non-caching baseline.
- SharedArrayBuffer-backed SoA lanes are allocated, but concurrent lock-free access is not implemented.
- No durable journal, fsync, io_uring, cross-process cache, or production dispatch is implemented.

A high cache-hit ratio is not a general speedup guarantee. The experiment separately reports normalized-node reuse, terminal-node reuse, and total avoided DAG-node execution. Per-task latency, batch throughput, and hit rate are separate metrics. This prototype does not claim 15 ns/task.
