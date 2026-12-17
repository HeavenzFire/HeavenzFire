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


## Extension validation — exact tested head
- Repository: `HeavenzFire/HeavenzFire`
- Branch: `research/missing-children-evidence-ledger-20261216`
- Exact tested code head: `4968450e06c3c7bc45edb77d84fb47fec9e06a0f`
- GitHub Actions run: [49896236876](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49896236876)
- Runtime: Python 3.12.16
- Result: **18 passed, 0 failed**.
- Test inventory includes the original 12 checks plus six extension checks: Georgia 78 claim remains unverified and separate from state-care totals; adjudicated vs charged case distinction; geographic edge provenance; no Greenville/I-20 edge invented; retention conflict not treated as destruction; all source metadata fingerprints recompute; no person-level identifiers in case/geography files.
- Source inventory: **28 records** (12 added in this extension).
- Count register: **21 measures** (3 Georgia measures added).
- Gaps register: **17 gaps** (4 extension gaps added).
- Added structured files: `data/cases.json`, `data/geography.json`, `data/retention.json`.
- Evidence-only documentation commit will follow this tested code head; no implementation code changes after tested head.

## Extension claims vs measured
- Georgia ORR/NCMEC **78 (2023)**: Muse-supplied lead, source locator and denominator unresolved; status remains unverified.
- Georgia state-care NCMEC 2018–2022: 1,790 unique children / 2,436 episodes; likely-CST subset 410 unique / 624 episodes. Not ORR UAC cohort.
- Atlanta: Georgia AG reported eight guilty pleas in a Fulton County case; DOJ separately reported an adjudicated Birmingham-to-Atlanta case involving an I-20 stop in Greene County, Georgia.
- Greenville-to-Atlanta I-20: **not established**. GBI's South Carolina-to-metro-Atlanta 2023 release is a charge with no named origin city or route. DOJ's I-20 stop is Greene County, GA, and a different adjudicated case.
- Retention: NARA 50-year schedule and current ORR policy guide 3-/5-year language recorded as unresolved series/custodian/authority conflict. No destruction inferred; no destruction evidence acquired.
- Source-content hashes remain null; metadata hashes are recomputed and tested.


## Source metadata correction and final extension rerun
- Georgia Senate hearing is dated November 6, 2023; the Government Publishing Office volume was published in 2025. Source metadata now records 2025 as the publication year, with the 2018–2022 cohort period retained in the count definitions.
- Exact tested code head: `552dbb8a7a1d247cf966aa8aeedecde8b9009ef5`
- GitHub Actions run: [49897407078](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49897407078)
- Python 3.12.16: **18 passed, 0 failed**.
- Source metadata fingerprint recomputation passed after the correction.

## Escalation evidence — 2026-12-16

### New transport and Hunt County records

- **Charged, not adjudicated:** DOJ's Dec 14, 2026 updated release and linked redacted indictment in *United States v. Fajardo et al.*, No. 4:26-cr-00463-O, describe allegations spanning San Antonio, Dallas and Fort Worth. The release says court filings allege Greyhound bus transport from San Antonio to Dallas and onward ground transport to Fort Worth. This is a charged allegation, not a conviction. No Greenville, TX link is stated. Source: DOJ release and linked 17-page redacted indictment: https://www.justice.gov/usao-ndtx/pr/grand-jury-indicts-11-illegal-aliens-tied-brutal-transnational-gang-north-texas-child
- **Adjudicated, forced labor:** Texas AG reports a Hunt County jury verdict finding a defendant guilty of continuous trafficking involving forced labor of adopted children, with a life sentence. The Texas Fifth Court of Appeals opinion in *Ex parte Barrett*, Nos. 05-19-00889-CR (trial causes 32470CR / 32471CR), reproduces the indictment allegations and pretrial procedural history. This is a Hunt County case associated with Greenville; it is not a child-transport corridor, not an ORR UAC case, and not conflated with sex-trafficking allegations. Sources: https://www.texasattorneygeneral.gov/news/releases/ag-paxton-announces-verdict-reached-hunt-county-human-trafficking-case and https://law.justia.com/cases/texas/fifth-court-of-appeals/2020/05-19-00889-cr.html
- No primary court document for the 2024 Willett case indictment was located in this pass; secondary reporting about its 2026 plea/sentence is not added as a primary indictment record.
- Existing boat record remains one adjudicated Alaska case documenting boat use to a cabin, with no waterway or broader route. Existing airline records remain single-case Iowa-to-Georgia and Texas-to-Fort Myers records, not recurring flight corridors.

### Georgia 78 locator recheck

A fresh exact-phrase/public-source search still did **not** locate a primary NCMEC/ORR table or record supporting the user-supplied Georgia 78 figure. It remains an unresolved lead with unknown denominator and unit; it is not converted into a verified count. The primary Senate/NCMEC materials instead locate Georgia DFCS foster-care figures for 2018–2022: 1,790 unique children and 2,436 missing episodes; NCMEC separately identified 410 as likely child-sex-trafficking victims, based on its risk classification. These are state foster-care figures, not ORR UAC counts. Sources: https://www.judiciary.senate.gov/imo/media/doc/2023-11-06_-_testimony_-_sahl.pdf and https://www.ossoff.senate.gov/press-releases/foster-care-investigation-ncmec-finds-that-410-children-reported-missing-from-dfcs-care-in-5-year-period-were-likely-victims-of-child-sex-trafficking/

### Retention authority reconciliation

- NARA schedule DAA-0292-2019-0009 is marked **Approved**. Item 1.1 (ORR federal UAC Case Management Database) and item 1.2 (UAC case files maintained by ORR care-provider grantees) both specify destroy no sooner than 50 years after cutoff; longer retention is authorized. Source: https://www.archives.gov/files/records-mgmt/rcs/schedules/departments/department-of-health-and-human-services/rg-0292/daa-0292-2019-0009_sf115.pdf
- NARA's former 2016 schedule listed five years for the database and three years for provider files, but NARA explicitly marks those authorities **DO NOT USE**, superseded on 2023-05-24 by the 2019 schedule items. Source: https://www.archives.gov/files/records-mgmt/rcs/schedules/departments/department-of-health-and-human-services/rg-0292/daa-0292-2016-0012_sf115.pdf
- The Sept 28, 2026 Federal Register SORN independently states 50 years after release from ORR custody and cites the 2019 NARA items: https://www.govinfo.gov/content/pkg/FR-2026-09-28/html/2026-19755.htm
- This reconciles the old 2016 3/5-year NARA authorities as superseded. ORR Policy Guide Section 5.4's shorter wording still needs a record-copy/custodian/contract crosswalk; do not assume it overrides active NARA schedule items. No actual destruction is inferred, and no destruction log has been located.
### Escalation CI result

- Workflow run: [49909307491](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49909307491), exact tested head `44649f18ac2e6a5549a62e1f9394773e26a44496`.
- **21 tests passed, 0 failed**, including the new Hunt County / North Texas status-separation tests and NARA supersession crosswalk checks.
- The first run failed one source metadata fingerprint test because the Florida source hash was mistyped during correction; the original fingerprint was recomputed from canonical metadata, restored, and the exact-head rerun passed.
### Greenville, Texas HSI primary-record correction

- DOJ's Western District of Texas release for the 2014 case identifies a **federal criminal complaint filed April 11, 2014**, not an indictment. It reports a 2014 jury conviction and life sentence, says the defendant was arrested in Greenville, and says the defendant was formerly of Del Rio. It does not say Greenville was the child's origin or destination. The transport mode is not specified in the release. Source: https://www.justice.gov/usao-wdtx/pr/greenville-tx-man-sentenced-life-federal-prison-transporting-minor-mexico-sexual
- **Indictment text pull status: BLOCKED / NOT APPLICABLE TO THE IDENTIFIED DOCKET SOURCE.** The public DOJ source describes a complaint, not an indictment; no indictment text for that case was located in this pass. Do not relabel the complaint as an indictment.
- The Hunt County Barrett appellate opinion is a separate Texas state matter and reproduces indictment allegations for a forced-labor case; it must not be mistaken for the 2014 Greenville HSI federal case.
- The 2014 HSI case remains an adjudicated one-case record with no Greenville-origin corridor edge. The newer North Texas 2026 indictment remains a separate charged, not adjudicated, San Antonio/Dallas/Fort Worth case.

## Texas FY2023 figure — official declaration corroboration (2026-12-17)

- The exact **16,394** Texas FY2023 sponsor-release figure is independently corroborated by Amy Copeland, Associate Commissioner of School Finance at the Texas Education Agency, in a declaration executed July 22, 2024 under penalty of perjury in *State of Texas et al. v. DHS et al.*, No. 6:24-cv-00306-JCB, E.D. Tex., Document 3-2, pages 2–3 (PageID 145–146). Paragraph 3 identifies the ACF/ORR state-release page and states 16,394 releases in FY2023 (Oct. 2022–Sep. 2023). Public copy: https://justiceactioncenter.org/wp-content/uploads/2024/08/Dkt-3-Plaintiff-TRO-PI-motion.pdf#page=76
- This is an official state-agency declaration citing the federal source page; it is stronger corroboration than the previously cited secondary tabulations. It does **not** replace the missing original ACF CSV bytes or establish a content hash. Keep content_sha256 null and retain the original-dataset capture/reconciliation gap until the source file is acquired.
- Independent citation lines: the declaration's source identification and value appear at lines 1467–1476 of the public PDF extraction; execution under penalty of perjury appears at lines 1488–1496.
