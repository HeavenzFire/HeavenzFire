# Missing-children evidence ledger

This is a public-source research and oversight ledger. It does **not** contain or seek private child, family, sponsor or case-level identifying data. Do not add names, dates of birth, A-numbers, case numbers, exact addresses, phone numbers, biometrics or re-identification keys.

## Core rule: keep measures separate

A custody transfer, sponsor release, unserved Notice to Appear (NTA), defective address, failed court appearance, unanswered contact attempt, and confirmed missing-child determination are different events or states. They must never be added together or relabeled as a missing-child total.

Definitions are in `data/definitions.json`; sourced and claimed figures are in `data/counts.json`; source inventory and provenance metadata are in `data/sources.json`; open research gaps are in `data/gaps.json`.

## Provenance and hashes

Each source has a deterministic SHA-256 fingerprint over its canonical metadata record (source ID, agency, title, date, URL, source type and scope note). This is explicitly **not** a hash of the underlying report or dataset. Original source bytes have not yet been downloaded and hashed; `content_sha256` is null until a dated source snapshot is acquired. Never describe a metadata fingerprint as proof that source content has not changed.

## Initial source inventory

- DHS OIG: OIG-24-46 (Aug 2024 management alert) and OIG-25-21 (Mar 2025 audit), including NTA, address-quality and runaway-location findings.
- HHS OIG: sponsor screening/follow-up audit and ORR placement/transfer oversight audit.
- GAO: ORR follow-up recommendations and DHS/HHS data-sharing gaps.
- ORR/HHS: daily custody/transfer/discharge data and monthly sponsor-release data.
- EOIR/DOJ: pending UAC court case statistics and NTA guidance.
- CBP: intake/referral and family-separation data; GAO historical audit.
- ICE: custody transfer, NTA service, address and case-monitoring responsibilities covered by DHS OIG.
- CRS: aggregate program overview and fiscal-year flow tables.
- DHS/ICE congressional responses: 2025 HSGAC post-hearing response on the 248,000 no-subsequent-contact initiative cohort and its reported dispositions.
- HHS OIG: 2026 review of ORR National Call Center safety reports.
- Texas: reported FY2023 state release figure, pending verification against original ACF/ORR source data.

## Claim status discipline

- `verified_primary`: directly supported by a primary government report or dataset surfaced in this research pass.
- `verified_primary_approximate` / `verified_primary_congressional_response`: government audit or congressional response supports an approximate aggregate, with stated scope and cutoff.
- `secondary_compilation` / `secondary_tabulation_needs_primary_recheck`: credible secondary presentation of government data; primary file reconciliation remains outstanding.
- `user_claim_unverified*`: supplied claim not yet established from an identified primary source.
- Do not compare or subtract counts unless the period, cohort, unit, and deduplication method match.

## Current evidence limits

DHS OIG OIG-25-21 reports exactly 448,820 ICE transfers to HHS ORR in FY2019–FY2023; 31,322 release addresses with blank, undeliverable or missing apartment details; and 34 children released in FY2023 to two addresses auditors found did not exist (only two were in immigration proceedings). It also reports >291,000 unserved NTAs as of May 2024, citing OIG-24-46, and >233,000 as of January 2025 in a narrower cohort that excludes children who crossed before Jan 1, 2021 and approximately 0.3% who applied for immigration relief. These NTA counts are different cohorts/cutoffs. OIG-25-21 also says ICE was not always aware of the location of approximately 600 UACs reported by HHS as fleeing ORR custody. Separately, DHS's 2025 congressional response describes an initiative cohort of about 248,000 children with no subsequent U.S. government contact, about 165,000 said to have aged out/left the U.S./otherwise ceased to qualify as UAC, and about 82,000 remaining for location and welfare checks; none of those totals alone is a confirmed-missing count. The approximately 157,000 located claim remains without a reproducible public method in the sources reviewed. Texas FY2023 16,394 is found in an ABA/Vera CILA slide deck attributed to ACF/ORR; the original ACF file must be checked.

## Run tests

```sh
python -m unittest discover -s tests -v
```

Python standard library only. No network calls, telemetry, child-level data, private data, or external side effects.


## Georgia / Atlanta / Greenville and retention extensions
- `data/cases.json` records public adjudicated outcomes separately from charges and operations; it contains no victim or private-person identities.
- `data/geography.json` stores only source-supported geographic edges. The GBI 2023 release supports a South Carolina-to-metro-Atlanta allegation but names neither Greenville nor I-20. A separate DOJ 2014 conviction records Birmingham-to-Atlanta travel and an I-20 stop in Greene County, Georgia. These do not establish a Greenville-to-Atlanta corridor or cross-case network.
- `data/counts.json` records the Muse-supplied Georgia ORR/NCMEC 78 figure as a pending-source claim. It is not independently verified in this pass. Georgia state-care NCMEC exhibits (2018–2022) separately report 1,790 unique missing children / 2,436 episodes and 410 unique likely child-sex-trafficking victims / 624 episodes; neither is the ORR UAC cohort.
- `data/retention.json` records the apparent NARA 50-year / ORR Policy Guide 3-/5-year language conflict by record series and custodian. It does not infer destruction. Care providers must seek prior ORR authorization before destruction or transfer under the current guide.
- Metadata SHA-256 values are recomputed by tests. Source-content hashes remain null pending capture of dated original source bytes.

## Transport-mode evidence extension

`data/transport_modes.json` is a supplemental, public-record-only register for boat and commercial-air transport evidence, plus the Greenville, Texas HSI case. It keeps adjudicated guilty pleas/verdicts/sentences distinct from charges, and records when a source establishes only a mode rather than a geographic corridor. The Greenville, TX defendant's residence/arrest city is not treated as the child's origin; the Alaska boat case establishes a boat trip to a cabin but no waterway or corridor; the Iowa-to-Georgia and Texas-to-Fort Myers records support case-specific air transport only. No route is inferred from a defendant's residence, arrest city, or unrelated cases. A test recomputes all four source metadata fingerprints and checks the non-edge/privacy boundaries.
