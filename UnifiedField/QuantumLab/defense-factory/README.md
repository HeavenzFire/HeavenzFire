# HeavenzFire Defense Factory

Local-first, read-only repository security scanner. Node.js built-ins only; no external packages.

## Commands

    npm test
    npm run scan
    npm run benchmark
    npm run daily
    npm run council -- [path-to-scan-report.json]

## v0.3 capabilities

- Deterministic source inventory and SHA-256 content hashes.
- Static patterns for common credential leaks, dynamic eval, shell-enabled child-process execution, disabled TLS verification and HTML sinks.
- Bounded worker_threads pool (maximum four workers).
- Incremental content-hash cache; unchanged files are still read and hashed but rule evaluation is reused.
- Exclusive cache lock, atomic cache replacement, corrupt-cache quarantine and deletion accounting.
- Serial-versus-parallel benchmark at 64 through 4,096 files; correctness assertions on every stage.
- Durable daily cycle journal, monotonic cycle IDs, single-runner lock, interrupted-cycle detection and full-cycle replay using the incremental hash cache.
- Optional 16-role orchestrator adapter. It calls the existing local DAG runner, persists progress/checkpoints and always leaves release decision at HOLD.
- Daily runner performs tests, benchmark and real QuantumLab scan hourly until local midnight.
- Read-only source policy. No automatic source edits, exploit execution, external network scans or deployment.

## Benchmark interpretation

Parallel workers have startup and I/O overhead. The benchmark reports measured speedup; small scans can be slower. Incremental caching avoids repeating rule evaluation on unchanged content, not disk reads or SHA-256 hashing. Workload doubling is not proof of exponential compute scaling.

## Limitations

- Findings are heuristic candidates and require source review; they are not confirmed vulnerabilities.
- No dependency advisory database/CVE matching is bundled.
- No runtime probing, exploit validation, automatic remediation or deployment.
- The 16-role output is model-generated review, not independent semantic proof. Release remains HOLD until independent verification.
- Daily runner is a local process, not a Windows service; it does not survive shutdown/reboot. On restart, an interrupted cycle is recorded and replayed from the beginning.

## Orchestrator review

The adapter uses the existing QuantumLab `sixteen-role-orchestrator.cjs` and a configured loopback inference endpoint. It does not execute model-generated code. Default concurrency is one to protect the local model runtime. Incomplete DAG output blocks dependent roles and does not pass the release gate.
