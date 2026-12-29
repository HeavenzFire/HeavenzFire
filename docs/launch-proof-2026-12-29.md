# 10,000-Dot Launch Proof with Optional Ollama Named Brain — 2026-12-29

## Execution classification

This is an **actual local execution** of the deterministic logical-Dot controller in one Node.js process. The 120 shards ran synchronously. This is not evidence of 10,000 autonomous AI agents, remote workers, or concurrent Dots. Model inference is counted separately and only when an Ollama `/api/generate` response succeeds.

## Named-brain inference contract

The controller accepts `OLLAMA_HOST` and `OLLAMA_MODEL`; `OLLAMA_HOST` may be a URL or host:port. It probes `GET /api/tags` and requires the exact configured model name to be listed before issuing inference requests. It then samples up to 10 Dots by default and calls `POST /api/generate` with `stream:false`. Set `OLLAMA_SAMPLE_COUNT` to change the sample (1–1000).

- A successful, non-empty `response` increments `modelInferenceCount` and `inferenceSuccesses`.
- Failed generation calls increment `inferenceFailures`; per-call total and average latency are recorded.
- Missing configuration, failed probe, or missing model produces `status: unavailable` and zero inference. Logical execution still runs all 10,000 Dots.
- Partial success is reported as `status: partial`; failed calls are never counted as inference.
- Deterministic consensus, hashes, and registry writes are never counted as model inference.

Example:

```sh
OLLAMA_HOST=http://127.0.0.1:11434 OLLAMA_MODEL=llama3.2:1b node tools/swarm/launch-10k.cjs ./artifacts/launch-10k
```

## Actual sandbox execution

Ollama was not configured in the execution sandbox, so the fail-closed path was exercised. No mock endpoint or synthetic model response was used.

| Metric | Result |
| --- | ---: |
| Logical Dots processed | 10,000 |
| Waves / shards | 6 / 120 |
| Tasks executed | 10,000 |
| Votes cast | 30,000 |
| Consensus passed / rejected | 10,000 / 0 |
| Pass rate | 100% |
| Errors | 0 |
| Duration | 253.690 ms |
| Throughput | 39,418.19 logical Dots/sec |
| Model inference successes | 0 |
| Model inference failures | 0 |
| Inference status | unavailable |
| Samples requested / attempted | 10 / 0 |
| Probe | not-run (OLLAMA_HOST missing) |
| SHA-256 chain | verified, 10,000 entries |
| Unique registry | verified, 10,000 entries |
| Ed25519 signature / receipt SHA-256 | verified / verified |
| GPT turns attributed | 1 |

Receipt SHA-256: `261ae3ec4873b8ad9aebaab368371b153b05dd2de87c272b86e467cfd8f9c38f`

## Reproduction

```sh
node --check tools/swarm/launch-10k.cjs
node tools/swarm/launch-10k.cjs ./artifacts/launch-10k
```

The controller writes the per-Dot hash chain, unique-instance registry, receipt, detached Ed25519 signature, public key, and verification report. Each run generates fresh timing metadata and an ephemeral keypair, so its receipt hash will differ.
