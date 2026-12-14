# HFWBC v3 predictive residual benchmark

This is an isolated, reproducible engineering experiment. It does not replace the existing HFQLOSS1 lossless path or claim a general-purpose compression breakthrough.

## What it tests

- A **GZip-per-record control** with a complete container header, per-record lengths, and a corpus SHA-256.
- **HFWBC3**, which tries GZip on the raw record and, when possible, GZip on the XOR residual against the immediately preceding decoded record.
- A fixed reset interval. The first record of every interval is encoded without a predictor, so decoder state is explicit and bounded.
- Exact round-trip verification using a SHA-256 over length-prefixed payload records.

The encoder chooses XOR residual mode only when its compressed representation is smaller than raw GZip for that record. The comparison includes container framing and the integrity header in both totals.

## Run

From this directory:

\`\`\`powershell
node --test .\\hfwbc-v3.test.cjs
node .\\hfwbc-v3.cjs --count 10000 --seed 729
node .\\hfwbc-v3.cjs --count 10000 --seed 729 --reset-interval 64 --json
\`\`\`

The default run creates 10,000 deterministic synthetic records in five grouped workload classes: JSON, CSV-like rows, log lines, source snippets, and pseudo-random binary. Grouping creates adjacent same-class records so the XOR predictor is actually exercised; random binary remains a negative-control class. It is a workload generator, not a substitute for a consented production corpus. No network calls or external dependencies are used.

## Interpretation

- Ratio is input bytes divided by complete container bytes. Above 1 means compression; below 1 means expansion.
- \`vsBaselinePercent\` is positive when HFWBC3 is smaller than the complete GZip control.
- Encode/decode timings are single-run observations, not statistically established throughput claims or speedups.
- Synthetic data is deterministic and may favor repeated structures. Validate against representative, authorized real-world corpora before making product claims.
- The container embeds reset interval, record count, frame modes, and corpus SHA-256. Decoder validates bounds, reset boundaries, exact lengths, trailing bytes, and the reconstructed corpus digest.
