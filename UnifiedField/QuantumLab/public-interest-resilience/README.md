# Public-Interest Resilience Infrastructure (prototype)

A local-first, evidence-led scaffold for protecting people, reducing escalation, improving information accessibility, and preserving institutional knowledge across project handoffs and generations.

## Implemented modules
- `resilience-core.cjs`: validates sourced event records, creates nonviolent de-escalation checklists, produces an honest English plain-language view, and creates durable handoff records.
- `evidence-ledger.cjs`: appends JSONL event records with a SHA-256 hash chain, duplicate-ID checks, and integrity verification.
- `*.test.cjs`: Node built-in tests for schema validation, provenance, de-escalation boundaries, continuity, ledger integrity, and tamper detection.

## Run tests
```powershell
node --test .\public-interest-resilience\*.test.cjs
```

## Event record rules
- HTTPS source required; source publisher and region required.
- Categories are observable public-interest domains, not supernatural classifications.
- Status defaults to `unverified`; confidence defaults to `low`.
- No names, personal contact details, precise private addresses, or sensitive personal records should be ingested.
- Preserve source URLs and original source material separately; never overwrite originals.
- Correlation and network topology are analytical signals, not proof of causation or conspiracy.

## Safety and governance
- Human review is mandatory for public-facing conclusions and interventions.
- No doxxing, retaliation, vigilantism, targeting, automated public accusations, or identification of supposed hidden actors.
- For imminent danger, prioritize immediate safety and appropriate emergency/protective services.
- Machine translation is not implemented in this scaffold. It explicitly labels translation as not performed rather than silently presenting English text as a translation.
- No background service, external API, world-news ingestion, or autonomous action is enabled.

## Next implementation stages
1. Add source adapters for public, licensed datasets with rate limits and source attribution.
2. Add multilingual translation behind a human-reviewed interface, preserving original text and recording model/version.
3. Add temporal and graph analytics with uncertainty and missingness reports.
4. Add exportable continuity packages, backups, restore drills, and independent audit review.

## Limitations
This is a prototype scaffold, not a deployed emergency response system, verified global observatory, translation service, or guarantee of continuity. The JSONL hash chain detects accidental or unsophisticated modification; it is not a digital signature, trusted timestamp, or protection against an attacker who can rewrite the entire ledger.

## AZRAEL CF-001 integration

The dashboard exposes `GET /api/azrael/status` and polls it every 10 seconds.
The adapter is read-only and loopback-pinned to `127.0.0.1:18842`. It checks
the 144-record registry, contained count, default-deny execution/network
boundary, and consistency between the emulator health and ledger-verification
responses. It independently verifies the Public-Interest Resilience ledger.

No AZRAEL event is automatically imported into the public-interest evidence
ledger: a simulation record is not a sourced public event. The two hash chains
remain separate and neither is externally signed or timestamp-anchored. The
dashboard panel is a status/verification view, not a cross-ledger attestation.
