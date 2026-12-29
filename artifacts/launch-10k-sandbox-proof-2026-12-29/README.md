# 256-worker sandbox execution record

This artifact records an unsuccessful sandbox-direct attempt of the `launch-10k` workload. The reconstructed Node entrypoint used forked OS workers, a paced 16-worker startup wave, 50 ms wave spacing, heartbeat messages, 64 injected worker kills, recovery/requeue, per-Dot Ed25519 receipts, and the 3.5 GiB summed-worker-RSS guard.

**Result:** the guard terminated the run. The sandbox spawned 240 distinct PIDs, reached 176 live workers, saw 224 workers report ready, completed 874/10,000 Dots, and recovered 64/64 injected kills. It did not establish a successful 256-worker / 10,000-Dot proof.

**Important fidelity limit:** this sandbox used a minimal `createOrchestrator` shim delegating to the reconstructed pool; it did not execute the full repository orchestrator dependency graph. The numbers are sandbox measurements, not hosted CI measurements. Latency percentiles were not emitted and are intentionally null. Model inference was zero.

The detached Ed25519 signature covers the exact bytes of `failure-proof.json`; verify with:

```sh
openssl pkeyutl -verify -pubin -inkey failure-proof-public-key.pem -rawin -in failure-proof.json -sigfile failure-proof.sig
sha256sum -c failure-proof.sha256
```
