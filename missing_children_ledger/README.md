# Missing-children evidence ledger

This is a public-source research and oversight ledger. It does **not** contain or seek private child, family, sponsor or case-level identifying data. Do not add names, dates of birth, A-numbers, case numbers, exact addresses, phone numbers, biometrics or re-identification keys.

## Core rule: keep measures separate

A custody transfer, sponsor release, unserved Notice to Appear (NTA), defective address, failed court appearance, unanswered contact attempt, and confirmed missing-child determination are different events or states. They must never be added together or relabeled as a missing-child total.

Definitions are in `data/definitions.json`; sourced and claimed figures are in `data/counts.json`; source inventory and provenance metadata are in `data/sources.json`; open research gaps are in `data/gaps.json`.

## Provenance and hashes

Each source has a deterministic SHA-256 fingerprint over its canonical metadata record (source ID, agency, title, date, URL, source type and scope note). This is explicitly **not** a hash of the underlying report or dataset. Original source bytes have not yet been downloaded and hashed; `content_sha256` is null until a dated source snapshot is acquired. Never describe a metadata fingerprint as proof that source content has not changed.

## Initial source inventory

- DHS OIG: OIG-25-21, ICE post-custody monitoring, NTA and address-quality findings.
- HHS OIG: sponsor screening/follow-up audit and ORR placement/transfer oversight audit.
- GAO: ORR follow-up recommendations and DHS/HHS data-sharing gaps.
- ORR/HHS: daily custody/transfer/discharge data and monthly sponsor-release data.
- EOIR/DOJ: pending UAC court case statistics and NTA guidance.
- CBP: intake/referral and family-separation data; GAO historical audit.
- ICE: custody transfer, NTA service, address and case-monitoring responsibilities covered by DHS OIG.
- CRS: aggregate program overview and fiscal-year flow tables.
- Texas: reported FY2023 state release figure, pending verification against original ACF/ORR source data.

## Claim status discipline

- `verified_primary`: directly supported by a primary government report or dataset surfaced in this research pass.
- `verified_primary_floor_only`: source supports a lower-bound statement (e.g. “more than 448,000”), not the exact user-supplied number.
- `secondary_compilation` / `secondary_tabulation_needs_primary_recheck`: credible secondary presentation of government data; primary file reconciliation remains outstanding.
- `user_claim_unverified*`: supplied claim not yet established from an identified primary source.
- Do not compare or subtract counts unless the period, cohort, unit, and deduplication method match.

## Current evidence limits

The accessible DHS OIG report highlights support >448,000 transfers, >233,000 unserved NTAs as of Jan 2025, >43,000 failures to appear among children served NTAs as of Oct 2024, and >31,000 address defects. These are different measures. The user-supplied 291,000+ unserved NTA figure needs a separate source/date/denominator reconciliation. The 34 children/two nonexistent addresses anecdote and approximately 157,000 located claim remain unverified in this pass. Texas FY2023 16,394 is found in an ABA/Vera CILA slide deck attributed to ACF/ORR; the original ACF file must be checked.

## Run tests

```sh
python -m unittest discover -s tests -v
```

Python standard library only. No network calls, telemetry, child-level data, private data, or external side effects.
