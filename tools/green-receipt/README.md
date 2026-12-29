# Signed green receipt and offline gate

Run from the repository root with Node.js 22:

~~~sh
node tools/green-receipt/create-receipt.cjs
node tools/green-receipt/verify-receipt.cjs artifacts/green-receipt/receipt.json artifacts/green-receipt/receipt-public.pem
~~~

The existing receipt generator still runs the Native Core, Consensus, Spirit Runtime, mirror/capability/lease, Gemini swarm, transactional-storage, slices A-D, and receipt-envelope Node test suites. It scans Spirit Runtime for private-key PEM, GitHub-token, and AWS-access-key patterns and signs canonical JSON with a fresh in-memory Ed25519 keypair. The private key is never written.

## ReceiptEnvelope v1

The signed payload now includes an envelope with exactly these fields:

- commitSha: 40-character lowercase Git commit SHA.
- envFingerprint: SHA-256 of canonical, recursively key-sorted runner environment JSON.
- testSuiteHash: SHA-256 of canonical test-group evidence.
- gates: named gate status and measured metric.
- timestamp: canonical UTC ISO-8601 timestamp with milliseconds.
- runnerId: bounded runner identity.

The required gates are consensus agreement ratio >= 0.67, measured inference generated-tokens/second finite and > 0, zero control characters in the declared test source/output, and > 0 passing tests with zero failures. The consensus metric is a deterministic four-vote contract fixture (three AGREE, one ABSTAIN); it is not represented as a live multi-agent session.

## Measure actual local inference

The inference gate is deliberately fail-closed. Without a real benchmark artifact, the receipt can still be signed and normally verified, but it is **not eligible** for offline bypass.

Run the existing loopback-only Ollama benchmark against an already-installed model (it never pulls a model), then point the receipt generator at its JSON output:

~~~sh
mkdir -p artifacts/green-receipt
node UnifiedField/PeerLink/ollama-worker-benchmark.cjs > artifacts/green-receipt/inference-benchmark.json
HF_INFERENCE_BENCHMARK_FILE=artifacts/green-receipt/inference-benchmark.json node tools/green-receipt/create-receipt.cjs
node tools/green-receipt/verify-receipt.cjs artifacts/green-receipt/receipt.json artifacts/green-receipt/receipt-public.pem --offline
~~~

PowerShell equivalent:

~~~powershell
New-Item -ItemType Directory -Force artifacts/green-receipt | Out-Null
node UnifiedField/PeerLink/ollama-worker-benchmark.cjs | Set-Content -Encoding utf8 artifacts/green-receipt/inference-benchmark.json
$env:HF_INFERENCE_BENCHMARK_FILE = "artifacts/green-receipt/inference-benchmark.json"
node tools/green-receipt/create-receipt.cjs
node tools/green-receipt/verify-receipt.cjs artifacts/green-receipt/receipt.json artifacts/green-receipt/receipt-public.pem --offline
Remove-Item Env:HF_INFERENCE_BENCHMARK_FILE
~~~

The benchmark must report ollama-local-inference, at least one successful request, zero failures, and finite positive generatedTokensPerSecond. It uses synthetic prompt text and loopback only; no prompts or outputs are persisted.

## Offline bypass policy

verify-receipt.cjs with --offline is the only bypass path. It requires a valid Ed25519 signature, tamper and wrong-key rejection, exact current-HEAD commit match, valid envelope fingerprints, all required gates passing, and an age strictly less than 24 hours. Expired, future-dated, wrong-commit, tampered, missing-gate, failed-gate, or unsigned receipts are rejected. Normal verification without --offline reports eligibility but does not bypass CI.

CI does not fabricate local inference throughput. If no measured benchmark is supplied, the inference gate is recorded as failed and offline bypass remains unavailable. A hosted-runner receipt is not represented as a local-workstation receipt.
