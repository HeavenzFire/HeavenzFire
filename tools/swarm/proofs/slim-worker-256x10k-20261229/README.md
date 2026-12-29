# Slim worker 256 x 10,000 sandbox proof

This is a measured sandbox-equivalent reconstruction of the `tools/swarm/launch-10k.cjs` workload contract. It is **not** evidence that the complete repository orchestrator dependency graph was executed. No model inference occurred.

## Result

- 256 peak concurrent forked OS workers; 320 distinct PIDs (64 kill/restart replacements).
- 10,000 / 10,000 Dots; 10,000 unique receipts; 10,000 verified Ed25519 worker receipts.
- 64 injected kills and 64 recoveries; 11,802 heartbeats; zero stale results; zero errors.
- p50 193 ms, p95 294 ms, max 2,783 ms; elapsed 20.512 s; 487.53 Dots/s.
- Worker flags: `--max-old-space-size=16 --max-semi-space-size=2 --no-opt --v8-pool-size=1`.
- Peak summed worker RSS 5,841,571,840 bytes; summed worker PSS 2,020,934,656 bytes; cgroup peak 2,743,730,176 bytes.
- 3.5 GiB guard passed using cgroup memory.current. Summed RSS is retained as a diagnostic because shared mapped pages are counted once per process in RSS.

## Verification

The detached Ed25519 signature covers `proof.json`.

```sh
openssl pkeyutl -verify -pubin -inkey proof-public-key.pem -rawin -in proof.json -sigfile <(base64 -d proof.sig)
sha256sum proof.json
```

The signed proof includes the 320 observed PIDs and the SHA-256 digest of the 10,000-line worker-receipt stream. The stream itself was retained in the sandbox run directory; it is not embedded in this repository artifact.

