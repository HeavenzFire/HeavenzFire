# Evidence packet — initial public-source ledger

- Repository: `HeavenzFire/HeavenzFire`
- Branch: `research/missing-children-evidence-ledger-20261216`
- Base: `main`
- Scope: source inventory, measure definitions, public aggregate claims, provenance metadata fingerprints, gaps register, draft congressional oversight questions.
- Private data: none collected or stored.
- External contact/spending: none.
- Merges: none.

## Claims vs measured evidence

| Measure | Figure | Status | Meaning |
|---|---:|---|---|
| DHS-to-HHS transfers FY2019–FY2023 | >448,000 | Primary report | Custody transfers, not missing children |
| Unserved NTAs as of Jan 2025 | >233,000 | Primary report | NTA service gap, not missing status |
| User-supplied unserved NTA claim | >291,000 | Unverified scope/date | Needs reconciliation against OIG count |
| Defective release addresses | >31,000 | Primary report | Blank/undeliverable/missing unit; not location proof |
| 34 children / two nonexistent addresses | 34 | Unverified anecdote | Exact report page and method outstanding |
| Failed to appear after NTA service | >43,000 | Primary report | Court appearance status, not missing status |
| Texas sponsor releases FY2023 | 16,394 | Secondary tabulation | Must verify against original ACF/ORR file |
| Located claim | ~157,000 | Unverified methodology | No disclosed reproducible method in this pass |

## Inventory and tests

- Source records: 13.
- Agencies/systems represented: DHS OIG, HHS OIG, GAO, ORR, EOIR, CBP, ICE, CRS, Texas, MPI.
- Required categories: 8 test methods.
- Tests: **9 passed, 0 failed** on Python 3.12.16; GitHub Actions run [49892258475](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49892258475), exact head `685e37723c1077f04102fdc645a9414ed8b039dd`.
- Test inventory: unique source IDs/URLs; required agency coverage; recomputed metadata fingerprints; metadata-vs-content hash labeling; definition separation; claimed-vs-verified status; privacy-field exclusion; gaps completeness.
- An earlier initial run failed 1 of 8 tests because the explicit `claimed_missing` category had not yet been added. The ledger and tests were corrected; the later exact-head run passed 9/9.
- Hashes: source metadata SHA-256 fingerprints populated; source-content hashes remain null until original bytes are captured. Metadata hashes are not content hashes.

## Limitations

- This is not a child-level registry and cannot determine which individual children are currently missing.
- Aggregate public data are not cohort-linked and cannot be summed or subtracted without matching definitions and deduplication.
- Some source pages and underlying data files remain to be downloaded, versioned and content-hashed.
- 291k, 34/two-address, and 157k claims remain unresolved pending exact source material and methods.
- No child-level information or private records were accessed.
