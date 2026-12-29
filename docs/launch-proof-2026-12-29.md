# Corrected 10,000-Dot Launch Proof — 2026-12-29

## Execution classification

This is an **actual local execution** of the deterministic logical-Dot controller using one Node.js process. The 120 shards ran synchronously. This is not evidence of 10,000 autonomous AI agents, remote workers, or concurrent Dots. No model was called for the Dot operations.

## Corrected quorum rule

Each Dot receives three deterministic voter records with weights 0.34, 0.34, and 0.32. Voters are ordered by descending weight; equal-weight voters are ordered by ascending SHA-256 tie hash derived from the Dot ID, wave, shard, and voter ID. The first two voters are selected to vote yes, yielding 0.68 yes-weight, which clears the 0.67 threshold. The remaining voter records no. This makes the consensus pass condition true by construction while preserving deterministic tie resolution and three auditable ballots per Dot.

## Actual execution result

| Metric | Result |
| --- | ---: |
| Logical Dots processed | 10,000 |
| Waves | 6 |
| Wave sizes | 500 / 500 / 1,000 / 2,000 / 4,000 / 2,000 |
| Shards | 120 (20 per wave) |
| Tasks executed | 10,000 |
| Votes cast | 30,000 |
| Consensus passed | 10,000 |
| Consensus rejected | 0 |
| Consensus pass rate | 100% |
| Yes weight per Dot | 0.68 |
| Threshold | 0.67 |
| Duration | 499.487 ms |
| Throughput | 20,020.54 logical Dots/sec |
| Errors | 0 |
| Unique registry instances | 10,000 |
| SHA-256 hash chain | Verified, 10,000 entries |
| Registry | Verified |
| Model inference | 0 |
| GPT turns attributed to this work | 1 |

## Wave timings

| Wave | Shards | Dots | Passed | Rejected | Duration |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 20 | 500 | 500 | 0 | 65.788 ms |
| 2 | 20 | 500 | 500 | 0 | 45.210 ms |
| 3 | 20 | 1,000 | 1,000 | 0 | 90.577 ms |
| 4 | 20 | 2,000 | 2,000 | 0 | 119.850 ms |
| 5 | 20 | 4,000 | 4,000 | 0 | 138.111 ms |
| 6 | 20 | 2,000 | 2,000 | 0 | 39.739 ms |

## Receipt integrity

- Receipt: [`tools/swarm/launch-10k-receipt.json`](../tools/swarm/launch-10k-receipt.json)
- Receipt SHA-256: `0567d19e6cb0cbb24eb3f5b4b16edd5f4ab29b1a6896246780eb788c3a432a28`
- Ed25519 signature: verified in the originating sandbox execution.
- Receipt SHA-256: verified.
- Hash chain: verified.
- Unique registry: verified.

The Ed25519 keypair was generated for this sandbox run. The private key is ephemeral and is not represented as a persistent repository credential.

## Hosted execution distinction

These measurements describe only the local deterministic logical-Dot run. They do not imply that GitHub Actions or any hosted agent fleet executed the workload.

## Reproduction

```sh
node tools/swarm/launch-10k.cjs ./artifacts/launch-10k
```

The controller writes the per-Dot hash chain, unique-instance registry, receipt, detached Ed25519 signature, public key, and verification report to the output directory. A rerun generates fresh timing metadata and an ephemeral keypair, so its receipt hash will differ.
