# HeavenzFire CPA Offline Invoice Demo (synthetic prototype)

**Status:** prototype code and acceptance harness; not a production accounting product.  
**Data:** four synthetic invoice text files only.  
**Remote inference:** no cloud fallback is implemented. The optional model path calls only `http://127.0.0.1:11434/api/generate` (local Ollama). Host-wide egress and runtime telemetry are not measured by this program.  
**Accounting boundary:** extraction and arithmetic/duplicate triage only; no tax classification, authenticity determination, ledger posting, payment, or accounting advice.

## What is actually implemented

- Reads four synthetic invoice text documents.
- Optional extraction using an explicitly named Ollama model over the fixed loopback endpoint.
- A fixture-only mode that does not call a model and is explicitly labeled as fixture extraction.
- Deterministic amount parsing into integer cents.
- Deterministic subtotal + tax arithmetic validation.
- Duplicate detection on normalized vendor + invoice number; all members of a duplicate group are blocked for human review.
- Ternary result: `+1` only for complete, arithmetically consistent, non-duplicate records; `0` for incomplete/unsupported extraction; `-1` for arithmetic mismatch or duplicate key.
- JSON report with human approval pending.

## Requirements

- Node.js 20 or later.
- For local model inference only: Ollama already installed and running locally, and a model already pulled. No download/install step is performed by this project.
- The model name must be supplied explicitly; `qwen2.5:3b` is an example only and is not asserted to be installed or benchmarked.

## Run

```sh
npm test
npm run demo:fixture
node src/demo.mjs --model qwen2.5:3b
```

`demo:fixture` validates the fixed extracted fixture and is not an AI inference demonstration. The third command uses local Ollama inference; it will fail if Ollama or the specified model is unavailable. No online API fallback exists.

## Fifteen-minute run of show

| Minute | Action | Evidence to show |
|---|---|---|
| 00–01 | State scope and synthetic-only boundary | README and fixture labels |
| 01–02 | Disconnect WAN before launch | OS network state, observed by operator |
| 02–03 | Show local model/runtime | `ollama list` and loopback health, operator-run |
| 03–04 | Show four synthetic documents | filenames and contents |
| 04–08 | Run local extraction | model name and request/response timings |
| 08–10 | Run deterministic checks | integer-cent arithmetic and duplicate grouping |
| 10–12 | Inspect ternary outcomes | +1 / 0 / -1 with reason codes |
| 12–13 | Inspect JSON report | human approval remains pending |
| 13–14 | Review measurements | cold/warm latency, RAM, CPU, errors, retries |
| 14–15 | State limitations and pilot boundary | no ledger posting, tax advice, authenticity guarantee, or production claim |

If WAN disconnection or local model inference is not demonstrated, call the session a **fixture-only workflow demo**, not an offline AI demo.

## Acceptance criteria

1. Node tests pass.
2. WAN is disconnected before model invocation; application continues to function.
3. The exact model name is recorded and the model is served by local Ollama.
4. No remote inference fallback is configured; application source targets loopback only.
5. Four records are extracted and all required fields are accounted for.
6. The duplicate group CC-1049 is identified (two rows blocked, one duplicate group).
7. CC-1050 arithmetic mismatch is exactly $17.00.
8. CC-1048 is the only `+1` record; duplicate rows and arithmetic mismatch are `-1`.
9. Human approval remains pending and no accounting action is executed.
10. Latency, CPU, RAM and failure counts are measured live and recorded without prefilled performance claims.

The application source being loopback-only is not, by itself, proof of host-wide zero egress or zero telemetry. A separate OS/network observation is required. Do not claim a security audit, compliance certification, production readiness, error-free accounting, cost savings, or revenue.

## Hardware assumptions (unverified)

The earlier 16 GB RAM / 10 GB free-storage figures are planning assumptions, not measured device facts or guaranteed minimums. Confirm actual CPU, RAM, GPU, free storage, Node version, Ollama version, model identifier, and cold/warm latency on the target machine before booking a live demonstration.

## Known limitations

- The sample inputs are plain text, not scanned PDFs or OCR.
- USD only; other currencies remain unknown.
- Invoice dates are shape-checked, not calendar/business validated.
- Duplicate key is vendor + invoice number; fuzzy matching is not implemented.
- Tax amount is added arithmetically, not judged for tax correctness.
- Local model extraction is probabilistic and requires human review.
- This prototype does not connect to QuickBooks, Xero, tax software, email, cloud storage, or a CPA practice-management system.
- No actual WAN-disconnected test or target-laptop benchmark is represented by the repository tests.
