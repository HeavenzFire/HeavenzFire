# War-Spending Adversary Audit

A local-first, stdlib-only Python toolkit for challenging defense and war-related spending with provenance, sunset review, incentive signals, ternary evidence gates, claims controls, and transparent peaceful-redirection arithmetic.

**Adversary stance:** challenge every program, contract, modification, outlay, recipient, district-benefit claim, and outcome claim. The adversary is waste, opacity, unsupported certainty, and incentives that reward spending without demonstrated public value—not people or communities.

## Status and scope

This branch provides an executable audit core and automated tests. It is not a populated federal spending database, legal determination, fraud detector, procurement adjudication, or live government-data connector. No live federal data has been imported. The included scenario is explicitly illustrative and is not an asserted saving or outcome.

Python 3.10+; standard library only.

```bash
python -m unittest tests.test_war_spending_audit -v
```

## Evidence model

Ledger event types: `appropriation`, `authorization`, `contract`, `modification`, `outlay`, `recipient`, `district_benefit`, `outcome`.

Each ledger event must include `source.url` (HTTP(S)) and `source.published_at`. Authorization events must additionally include a valid ISO expiry date (`expires_on`). Each stored record adds a UTC `recorded_at`, monotonically increasing `sequence`, `previous_hash`, and SHA-256 `record_hash` over canonical JSON. `verify()` checks source presence, sequence, chain continuity, and content hash.

This is **tamper-evident, not tamper-proof**. A person able to rewrite the complete file can recompute the chain. Periodically export and independently sign/anchor the head hash; use a separate custodian or immutable external archive for stronger custody. The implementation assumes one writer per ledger file; add an inter-process lock or transactional store before concurrent writes.

A source URL is provenance, not proof of truth. Store the exact source publication date, retrieval date, scope, relevant page/table/record locator, and uncertainty with each substantive claim. Preserve original source artifacts and hashes under an approved records policy.

## Three-state gates

- `PASS (+1)`: all stated requirements are supported by the evidence supplied.
- `HOLD-INSUFFICIENT-EVIDENCE (0)`: evidence is missing or review is still required. The result lists the missing fields or review step.
- `FAIL (-1)`: a requirement is contradicted, an authorization has expired without valid renewal evidence, or a claim fails a mandatory claims guard.

A HOLD is not a soft PASS. A FAIL is not a criminal finding.

## Sunset policy

Every program/authorization record supplied to `sunset_scan` should carry an ISO-8601 expiry date. `sunset_gate` evaluates one record and `sunset_scan` batch-evaluates program/authorization records, flagging records within the configured warning window (default 180 days). Missing expiry dates return HOLD; no date is invented. Expired authority defaults to expire. Even strong renewal evidence yields HOLD and requires a separate human reauthorization; evidence never silently extends legal authority. The scanner must be invoked by a reporting cycle or caller; no background scheduler is included.

## Incentive signals

`incentive_signals` emits review prompts for cost-plus terms, government-to-contractor role transitions, reported lobbying alignment, agency spend-down incentives, political-benefit indicators, conflict-of-interest indicators, unverified jobs claims, contractor-benefit concentration, concentrated benefits with diffuse costs, and benefit records spanning multiple districts. Each input record must carry a dated source; unsourced inputs are explicitly flagged and not interpreted. Benefit-share/cost-share signals require normalized fractions on the same denominator and fiscal scope. These are **signals for audit**, not findings of corruption, illegality, improper influence, or intent. Thresholds are explicit and configurable. Before interpretation, normalize award dollars, subcontracting, ownership, jobs, district boundaries, dates, and person-role records; retain source-level provenance and give named parties a fair opportunity to correct data.

The current core accepts structured records and flags patterns. It does not infer beneficial ownership, lobbying influence, campaign contributions, conflicts of interest, or causal political benefit from incomplete data.

## Claims guard and classifications

Every claim must be classified as one of:
- `verified_fact`: directly supported by a cited primary record; certainty must be `low` or `documented` uncertainty.
- `estimate`: sourced calculation or modeled estimate; disclose method and uncertainty.
- `scenario`: conditional arithmetic under explicit assumptions; never describe as a realized saving or outcome.
- `opinion`: value judgment or interpretation; label it as opinion.

Numeric claims require a source URL, publication date, as-of date, scope/definition, and uncertainty. The guard rejects any numeric claim without a source, rejects uncited facts/estimates, and HOLDs incomplete context or overstated fact certainty. The UI/reporting layer should render the classification next to every claim and never aggregate unlike scopes or fiscal years without an explicit reconciliation.

## Peaceful redirection scenarios

`redirect_scenario` accepts an independently audited savings amount and allocation shares, then returns arithmetic for named categories. Example categories include pediatric care, family support, soldier homecoming, housing, health, education, and transition services. The function does not claim the savings exist, appropriate funds, or forecast service outcomes. Shares must be nonnegative and total no more than 100%; unallocated share is shown.

Illustrative fixture: `examples/illustrative_redirect_scenario.json`. Its $1,000,000 input is a teaching assumption only—not a factual savings estimate.

## Data collection and audit workflow

1. Ingest source-backed appropriations, authorizations, awards, modifications, obligations/outlays, recipient and district records, and measurable outcomes as separate events.
2. Preserve source URL, publication date, retrieval timestamp, source locator, fiscal year, nominal/constant-dollar basis, program identifier, and scope.
3. Reconcile obligations vs. outlays; avoid adding contract ceilings, options, obligations, and disbursements as if they were equivalent.
4. Apply the claims guard before displaying totals or narrative.
5. Review incentive signals with underlying records and counter-evidence.
6. Run sunset checks at each reporting cycle; route HOLDs to a human reviewer before renewal.
7. Publish no external report from this tool automatically. Export only after human review and source-level verification.

Potential primary-source starting points (availability and coverage must be checked for each question):
- USAspending.gov: https://www.usaspending.gov/
- GAO reports: https://www.gao.gov/reports-testimonies
- Congressional Budget Office: https://www.cbo.gov/
- Congressional Research Service reports: https://crsreports.congress.gov/
- Federal Register: https://www.federalregister.gov/
- Government Accountability Office Contracting Data: https://www.gao.gov/

## Hard operating limits

This package is analysis-only. It has no network client, credential handling, spending/payment capability, external posting, messaging, contact workflow, deletion workflow, or autonomous authorization renewal. It does not merge branches, create pull requests, or write to `main`. Data imports and publication must remain separately authorized and human-controlled.

## Known limitations / next engineering steps

- No live federal data adapter, cross-source entity resolution, UI/dashboard, independent signature service, or immutable external anchoring is implemented.
- No claims about trillion-scale totals, savings, jobs, political influence, or outcomes are preloaded.
- Before operational use, add source-specific adapters with schema validation, fiscal-year and accounting-basis reconciliation, duplicate detection, corrections/version history, role-based review, privacy controls, and independent audit.
