# Distributed agent process proof

Zero-dependency Node.js proof using `child_process.fork()` and IPC. Logical Dots are jobs, not OS processes. The coordinator assigns monotonic fencing epochs and bounded leases; child processes emit heartbeats and completion messages. A deterministic crash injection kills one worker before completion. The coordinator recovers its in-flight Dot, starts a replacement OS process, and deduplicates accepted terminal receipts by Dot ID. Each accepted receipt is signed with Ed25519; the run verifies every signature and signs an aggregate attestation.

Run:
```sh
node tools/swarm/distributed-agent-proof.cjs
node --test tools/swarm/distributed-agent-proof.test.cjs
```

Default full run: 10,000 logical Dots arranged as 100 shards of 100, eight concurrent worker slots. Injected restart means nine distinct PIDs across the run, not nine simultaneous workers and not 10,000 OS processes. Inference is zero: workers perform deterministic CPU work only. No external dispatch occurs. The receipt contains all signed Dot receipts, PIDs, IPC/heartbeat counts, recovery evidence, p50/p95 latency, public verification key, receipt-set digest, and signed attestation. Set `HF_PROOF_OUT` to choose the output path; outputs are exclusive-create and are never overwritten.
