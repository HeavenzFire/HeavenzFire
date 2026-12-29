# 10,000-Dot Launch Proof — 2026-12-29

## Scope and execution classification

This artifact records an **actual local execution** of the deterministic logical-Dot controller in Node.js. It is not evidence that 10,000 autonomous AI agents, remote workers, or concurrently executing Dots were launched. The 120 shards were processed synchronously by one local Node.js process. The voting operations were deterministic SHA-256-derived ballots; they did not invoke a model.

## Execution plan

- Runtime: Node.js v22.16.0, Linux x64
- Waves: 6
- Shards: 20 per wave; 120 total
- Dots per wave: 500 / 500 / 1,000 / 2,000 / 4,000 / 2,000
- Tasks: one task per logical Dot
- Voters: voter-alpha (0.40), voter-beta (0.35), voter-gamma (0.25)
- Consensus threshold: 0.67 yes-weight
- Integrity: SHA-256 per-record hash chain and unique-instance registry

## Measured result

| Metric | Result |
| --- | ---: |
| Logical Dots processed | 10,000 |
| Waves | 6 |
| Shards | 120 |
| Tasks executed | 10,000 |
| Votes cast | 30,000 |
| Consensus passed | 2,453 |
| Consensus rejected | 7,547 |
| Consensus pass rate | 24.53% |
| Consensus threshold | 0.67 |
| Duration | 715.665 ms |
| Throughput | 13,973.02 Dots/sec |
| Errors | 0 |
| Unique registry instances | 10,000 |
| Hash-chain verification | PASS |
| Registry verification | PASS |
| Model inference calls | 0 |
| GPT inference turns attributed to this interaction | 1 |

The pass/reject totals are the observed deterministic result for the recorded run, not a claim about the quality of model-generated decisions.

## Wave breakdown

| Wave | Shards | Dots | Consensus pass | Pass rate | Duration |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 20 | 500 | 117 | 23.40% | 38.559 ms |
| 2 | 20 | 500 | 131 | 26.20% | 21.848 ms |
| 3 | 20 | 1,000 | 251 | 25.10% | 34.972 ms |
| 4 | 20 | 2,000 | 470 | 23.50% | 114.793 ms |
| 5 | 20 | 4,000 | 1,002 | 25.05% | 456.399 ms |
| 6 | 20 | 2,000 | 482 | 24.10% | 49.043 ms |

## Receipt integrity

- Receipt file: [`tools/swarm/launch-10k-receipt.json`](../tools/swarm/launch-10k-receipt.json)
- Receipt SHA-256: `ce1f97bfbc444d3bc074256c11b5d7f1a5cbc01af89608f4358403c21c709207`
- Ed25519 signature verification: PASS in the originating execution environment
- Receipt SHA-256 verification: PASS
- Hash-chain verification: PASS (10,000 entries)
- Registry verification: PASS (10,000 unique IDs)

The originating sandbox also emitted a detached signature and public key. This repository change includes the requested JSON receipt; it does not represent the sandbox's ephemeral private signing key as a durable repository credential.

## Hosted CI status at capture

GitHub Actions run [`52151447337`](https://github.com/HeavenzFire/HeavenzFire/actions/runs/52151447337) was observed with 20 Wave 1 jobs, all `queued`, with 0 running and 0 completed. This is a point-in-time status snapshot, **not** a successful CI result and not evidence that those jobs executed the local 10,000-Dot run.

## Reproduction

Run the controller with Node.js:

```sh
node tools/swarm/launch-10k.cjs ./artifacts/launch-10k
```

The controller writes the chain, instance registry, JSON receipt, detached Ed25519 signature, public key, and verification report to the supplied output directory. Each execution generates a fresh keypair and fresh timing/receipt metadata, so a rerun is a new run and will not reproduce the original receipt hash byte-for-byte.
