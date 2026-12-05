# Public-Interest Resilience (prototype)

A local-first, evidence-led component for structured public-interest observations, nonviolent de-escalation guidance, and continuity handoffs.

## Included

- `resilience-core.cjs`: validates sourced event records, produces a safety-first de-escalation checklist, provides an honest plain-language view, and creates a continuity handoff.
- `evidence-ledger.cjs`: appends JSONL records with a SHA-256 hash chain, duplicate-ID checks, and integrity verification.
- `server.cjs`: optional loopback-only HTTP API. It binds only to `127.0.0.1`; it does not fetch external sources or take autonomous actions.
- `phase-lock-144.cjs`: deterministic, seeded classical simulation of 144 logical roles across two 72-role domains, including coherence, phase-error, convergence, and message-count metrics. Node availability can be changed to test dropout and rejoin recovery.
- `phase-lock-144.test.cjs`: topology, determinism, convergence, frequency-spread, dropout/rejoin, and invalid-input tests. Runs stop on first threshold attainment by default.
- `phase-lock-expanded.cjs`: reproducible 10-seed sensitivity matrix and 18-case dropout/rejoin experiment. Writes `phase-lock-expanded-results.json` locally.
- Node built-in tests for event validation, human-review boundaries, continuity labeling, ledger append, duplicate rejection, and tamper detection.

## Phase-lock results

See [the sensitivity report](../../../docs/PHASE-LOCK-144-SENSITIVITY-REPORT.md) for the 90-run parameter study, 18 recovery trials, measured outcomes, and interpretation limits. The best tested configuration reached both thresholds in 60% of runs; it is not yet robust enough to be called production-ready.

## Run

From the repository root:

```powershell
node --check .\UnifiedField\QuantumLab\public-interest-resilience\server.cjs
node --test .\UnifiedField\QuantumLab\public-interest-resilience\*.test.cjs
node .\UnifiedField\QuantumLab\public-interest-resilience\phase-lock-expanded.cjs
node .\UnifiedField\QuantumLab\public-interest-resilience\server.cjs
```

Default local endpoint: `http://127.0.0.1:18840`.

## Event record rules

- HTTPS source URL, publisher, region, category, severity, and observation time are required.
- Categories describe observable public-interest domains, not supernatural classifications.
- New records default to `unverified` and low confidence.
- `personalDataScreening` is always `human_review_required`; this code does not detect or redact personal data.
- Preserve source originals and attribution separately. Never overwrite original source material.
- Correlation and graph topology are analytical signals, not proof of causation, coordination, or conspiracy.

## Governance

- Human review is mandatory before public-facing conclusions or interventions.
- No doxxing, retaliation, vigilantism, targeting, automated accusations, or identification of supposed hidden actors.
- For imminent danger, prioritize immediate safety and appropriate emergency/protective services.
- Machine translation is not implemented. The output explicitly reports that no translation occurred.
- No external ingestion, global news feed, social-network topology analytics, backup service, or autonomous action is enabled. The phase-lock module is a mathematical simulation only; it does not instantiate agents, connect devices, measure physical oscillators, or establish real-world synchronization.

## Integrity limits

The SHA-256 chain detects accidental or unsophisticated modification. It is not a digital signature, trusted timestamp, external anchor, or defense against an attacker able to rewrite the entire ledger. The file assumes one writer; concurrent multi-process writes are not supported.

This is a local prototype component—not a deployed emergency response system, verified global observatory, translation service, live 144-agent network, physical phase-lock measurement, or guarantee of continuity. Simulation convergence is conditional on the declared model, parameters, seed, and topology; it is not evidence of physical resonance or field effects.
