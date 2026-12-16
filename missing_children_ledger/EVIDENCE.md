# Evidence packet — public-source missing-children ledger

- Repository: `HeavenzFire/HeavenzFire`
- Branch: `research/missing-children-evidence-ledger-20261216`
- Base: `main`
- Exact tested code head: `bfe959427f66ccf5c8af88e0e1eac15667dd4e28`
- Scope: source inventory, definition-separated public counts, provenance metadata fingerprints, gaps register, congressional oversight questions.
- Private data: none collected or stored.
- External contact/spending: none.
- Merges/main writes: none.

## Claims vs measured evidence

| Measure | Figure | Status | Meaning |
|---|---:|---|---|
| ICE transfers to HHS ORR, FY2019–FY2023 | 448,820 | DHS OIG primary | Custody transfers, not missing-child cases |
| Unserved NTAs as of May 2024 | >291,000 | DHS OIG primary (OIG-24-46, cited by OIG-25-21) | NTA service gap in May 2024 cohort |
| Unserved NTAs as of Jan 2025 | >233,000 | DHS OIG primary | Later, narrower cohort; excludes pre-Jan-2021 arrivals and about 0.3% applying for immigration relief |
| Release-address defects | 31,322 | DHS OIG primary | Blank, undeliverable or missing apartment number |
| FY2023 releases to two nonexistent addresses | 34 | DHS OIG primary | Only 2 were in immigration proceedings; 1 later failed to appear |
| Reported runaway UACs whose location ICE did not always know | ~600 | DHS OIG primary | HHS-reported runaways from ORR custody, FY2019–FY2023; not necessarily current unresolved cases |
| Served-NTAs failures to appear, as of Oct 2024 | >43,000 | DHS OIG primary | Court attendance status, not missing status |
| DHS no-subsequent-contact initiative cohort | ~248,000 | DHS congressional response | Released from ORR care with no later U.S. government contact identified |
| No-contact cohort disposition | ~165,000 | DHS congressional response | Reached majority, left U.S., or otherwise no longer qualified as UAC; not necessarily located/safety-checked |
| Remaining for locating/welfare checks | ~82,000 | DHS congressional response | Remaining subset at time of 2025 response; not a confirmed missing count |
| Locating attempts by June 17, 2025 | >55,000 | DHS congressional response | Attempts, not unique children located |
| Texas sponsor releases, FY2023 | 16,394 | Secondary tabulation | Must verify against original ACF/ORR state file |
| Later located claim | ~157,000 | Official/public claim; method unresolved | No public reproducible cohort, deduplication or welfare-verification method identified |

## Source inventory and hashes

- Source records: **16**.
- Coverage: DHS OIG (OIG-24-46 and OIG-25-21), HHS OIG, GAO, ORR, EOIR, CBP, ICE, CRS, DHS/ICE congressional response, Texas-related ACF/ORR data, MPI.
- Each source has a SHA-256 fingerprint of its canonical metadata record.
- **Source-content hashes are not yet populated**: `content_sha256` remains null until original PDF/CSV/HTML bytes are downloaded as dated snapshots. Metadata fingerprints are not content hashes.

## Tests

- GitHub Actions run: [49892910157](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49892910157)
- Runtime: Python 3.12.16
- Result: **12 passed, 0 failed**.
- Exact tested code head: `bfe959427f66ccf5c8af88e0e1eac15667dd4e28`.
- Coverage: agency inventory; unique source IDs/URLs; recomputed metadata fingerprints; metadata/content hash distinction; definition separation; claimed-vs-verified status; privacy-field exclusion; gaps completeness; distinct OIG cohorts/cutoffs; 34-address anomaly vs approx 600 reported runaways; 248k/165k/82k/55k no-contact initiative categories kept separate from located claims.

Earlier CI runs exposed and corrected two issues: missing explicit `claimed_missing` category and one incorrect metadata fingerprint. The passing run above is on the corrected tested head.

## Limitations / next evidence work

- This is not a child-level registry and cannot determine which individual children are currently missing.
- No unique-child reconciliation across CBP, ORR, ICE, EOIR, USCIS and state records has been performed.
- The approximately 157,000 located claim remains unverified at the level of cohort definition, unique-child deduplication, evidence standard, overlap with the 248,000/82,000 initiative cohort, and independent welfare verification.
- Texas FY2023 16,394 still requires direct reconciliation against original ACF/ORR data.
- Raw source bytes and content hashes remain outstanding.
- No child-level information or private records were accessed.
