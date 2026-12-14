# W3-4 Mineral Rights Research Framework

**Status:** research framework v1.0 (not a title opinion, appraisal, legal conclusion, or transaction recommendation)  
**Repository:** HeavenzFire/HeavenzFire  
**Branch:** research/w3-4-mineral-rights-framework  
**Governance:** GPT authors/integrates; Muse independently verifies; Zach approves. No merge to `main`.  
**Research-only constraint:** no contacting anyone, no offers, negotiations, filings, purchases, sales, leases, payments, or other transactions.

## 1. Purpose and operating principles

Provide a repeatable, evidence-first workflow to identify the nature, apparent chain, encumbrances, production context, and research-level economic characteristics of a mineral interest in the United States.

The system must:
- Separate **observed fact**, **source assertion**, **analyst inference**, **calculation**, and **unresolved question**.
- Treat each state, mineral type, land class, and instrument as a separate legal context.
- Preserve the exact legal description and the source instrument; never infer ownership from a tax roll, family relationship, surface ownership, map overlay, royalty check, or operator database alone.
- Distinguish mineral fee, executive right, leasing right, bonus, delay rental, royalty, nonparticipating royalty, overriding royalty, working interest, production payment, and surface-use rights.
- Record negative searches and coverage limitations. “Not found” is not “does not exist.”
- Use dates, source versions, retrieval timestamps, and document hashes for reproducibility.
- Never silently resolve conflicting evidence. Escalate material conflicts to a qualified title professional/attorney in the relevant jurisdiction (outside this system's no-contact scope).

## 2. U.S. mineral-estate fundamentals

### 2.1 Unified and severed estates

A unified estate holds surface and minerals together. A severance occurs when an instrument, reservation, grant, patent, statute, or other legally effective event separates some or all mineral ownership or associated rights from the surface estate. A severed mineral estate can be conveyed, inherited, partitioned, leased, or otherwise burdened independently, subject to governing law and instrument language.

A severance may be:
- **By reservation:** grantor conveys surface but reserves all or a stated fraction/type of minerals.
- **By grant:** grantor conveys all or a stated fraction/type of minerals while retaining surface.
- **By prior sovereign/federal/state disposition:** original patent or statute reserves minerals, or a public mineral estate remains outstanding.
- **By later subdivision/inheritance:** interests become fractional through deeds, wills, probate, intestacy, partition, entity succession, or trust instruments.

Never assume “minerals” includes every substance. The deed, historical grant, applicable statutes, case law, and state-specific mineral definitions determine the scope. Oil and gas are commonly treated as minerals, but substances such as groundwater, sand/gravel, coal, lignite, geothermal resources, pore space, and hard-rock minerals can be treated differently depending on jurisdiction and context.

### 2.2 Bundle of rights

Model rights separately rather than using a single generic “owner” field:
- Mineral ownership / mineral fee.
- Right to lease or executive right.
- Bonus and delay-rental entitlement.
- Lease royalty / nonparticipating royalty.
- Right to receive production in kind or proceeds.
- Working interest and operating-cost obligations.
- Overriding royalty and production payments.
- Surface access/use, accommodation, damage, and subsurface storage/pore-space rights.
- Rights to specific minerals, formations, depths, seams, or geographic intervals.

A party may own one right without owning the others. A lease can burden the mineral estate without conveying the underlying mineral fee. A royalty interest generally bears no ordinary drilling/operating-cost share, but deductions, post-production costs, taxes, and marketing terms depend on the instrument and state law.

### 2.3 Leasing concepts

A mineral lease is a contract whose actual text controls. Capture, at minimum:
- Parties/capacity and authority to execute.
- Effective date, recording date, county, instrument number and legal description.
- Covered minerals, lands, depths/formations, and exclusions.
- Primary term, extension options, continuous-development/operations clauses.
- Habendum clause and production/savings clauses.
- Royalty rate and measurement basis (gross proceeds, market value, proceeds, volume, or other formula).
- Oil/gas/NGL/other product treatment.
- Post-production deductions, gathering, compression, processing, transportation, marketing, and affiliate sales.
- Shut-in royalty, delay rental, dry-hole, force majeure and cessation provisions.
- Pooling/unitization authority, limits, allocation and notice requirements.
- Surface-use restrictions, accommodation, damages, water, roads, pipelines and restoration.
- Assignment, depth severance, Pugh clauses, warranty/indemnity, audit, payment timing and suspense.
- Release/termination, recording, and notice provisions.

Do not apply a generic “standard lease” assumption. Terms differ by state, mineral, vintage, negotiated form, and statutory overlay.

### 2.4 Royalties and interest math

Use decimal interests and preserve source precision.

Definitions:
- **Gross acres (GA):** acreage in the described tract or relevant tract portion.
- **Mineral ownership fraction (MOF):** fraction of the mineral estate owned by the subject owner.
- **Net mineral acres (NMA):** generally GA × MOF, after applying tract geometry, depth/mineral scope, and valid prior reservations/conveyances. This is a research calculation, not a title determination.
- **Lease royalty rate (LR):** lease royalty fraction.
- **Unit acres (UA):** legally designated unit acreage relevant to allocation.
- **Net revenue interest (NRI):** share of production revenue attributable to the interest after applicable burdens and allocation. It is not interchangeable with NMA or lease royalty.

A simplified screening identity sometimes used for an unburdened mineral owner is:
`illustrative royalty decimal = NMA / UA × LR`
This is **not universally valid**. Unit participation factors, tract allocation, depth/formation limits, lease burdens, nonparticipating royalties, overrides, cross-conveyances, pooling clauses, and state rules may change the result. The controlling unit designation, lease and governing law must be examined.

For a leasehold working interest, a simplified screening relationship may be:
`NRI = working-interest decimal − applicable royalty/override/other burdens`
Do not compute without identifying every burden and the contractual production allocation.

### 2.5 Pooling and unitization

- **Voluntary pooling:** combines separately owned tracts/interests under lease or agreement for development and allocation.
- **Compulsory/statutory pooling:** a regulator or statute may permit pooling under jurisdiction-specific prerequisites, notice, election and compensation rules.
- **Unitization:** coordinates operations across a reservoir/field or defined area, often with allocation based on a technical formula; it is not identical to pooling.
- **Communitization / federal unit agreements:** federal lease instruments and federal regulations may impose distinct approval and allocation requirements.

Verify: authority in each lease; statutory/regulatory order; unit agreement/declaration; approved plat; effective date; amendments; participating acreage; tract allocation factor; depth/formation; well status; royalty treatment; unleased-interest treatment; and whether the instrument is recorded in the county and/or filed with the regulator/land agency. Never infer that a nearby well places a parcel in a unit.

### 2.6 Title chain and public records

There is no single comprehensive national county-level registry for private mineral title. Research generally begins with the county recorder/clerk for the land location and traces the chain from a reliable root of title through every relevant conveyance and probate/succession event.

Minimum title-chain sequence:
1. Normalize the legal description: state, county, survey/meridian/township/range/section or lot/block/abstract, tract, acreage, and depth/mineral scope.
2. Identify the original patent/grant or other root instrument and any sovereign reservations.
3. Search grantor and grantee indexes, deed books, official records, probate records, and related indexes for the required period under state title standards.
4. Capture deeds, mineral deeds, royalty deeds, reservations, exceptions, corrections, assignments, releases, leases, ratifications, pooling/unit instruments, easements, judgments, liens, tax sales, probate orders, wills, affidavits of heirship (where recognized), entity records and bankruptcy orders as relevant.
5. Read the complete instrument, not only index metadata. Verify exhibits, signatures, acknowledgments, legal descriptions, recording stamps and referenced documents.
6. Reconcile acreage and fractional interests through every branch of the chain. Maintain a conveyance/reservation ledger.
7. Check probate, intestacy, trusts, entity authority, marital/community-property rules, survivorship, and escheat/unclaimed-property issues as applicable.
8. Search current and historical leases, assignments, releases, amendments, depth severances, unit designations, and production/cessation facts that may affect lease status.
9. Build a tract-level ownership hypothesis with citations and unresolved gaps.
10. Obtain a jurisdiction-appropriate title opinion or other qualified legal review before treating the result as established ownership.

County records are not necessarily complete, indexed uniformly, or conclusive. Recording acts, notice, delivery, acknowledgment, indexing, marketable-title statutes, limitations, dormant-mineral statutes, adverse possession, probate law and curative rules vary by state.

## 3. Federal, state and tribal land

### 3.1 Federal minerals / BLM

First determine whether the federal government owns the surface, minerals, or both. Federal mineral interests may exist beneath privately owned surface (split estate). Identify the managing agency and applicable land status, withdrawal, patent, reservation, lease, permit, claim, unit, and right-of-way records.

Research channels:
- BLM Mineral & Land Records System (MLRS) and MLRS public reports for federal mineral/land cases, leases, claims and authorizations.
- BLM land status plats, historical indexes, tract books, survey plats/field notes and case files as available.
- BLM Geospatial Business Platform and official land-status resources.
- General Land Office (GLO) records for original federal patents, surveys and land title documents.
- USFS records and land-management plans where National Forest System surface is involved; official federal mineral title/records may still be maintained through BLM.
- Applicable statutes and regulations, including the Mineral Leasing Act, Mining Law of 1872, FLPMA, Stock-Raising Homestead Act, federal split-estate rules, and mineral-specific regulations.

Do not conflate:
- Locatable minerals (subject to Mining Law framework, subject to land status and exclusions);
- Leasable minerals (e.g. federal oil/gas, coal, potash and other statutory categories);
- Salable/mineral materials (generally contract or permit framework);
- Private patented mineral claims;
- Federal reserved minerals under a split estate.

MLRS is a research source, not a substitute for the complete official case file or legal land-status determination. Confirm the current system coverage and migration limitations before relying on absence of a record.

### 3.2 State minerals

Each state has its own constitution, statutes, regulations, agency structure, land-office records, leasing forms, royalty rules, pooling authority, title doctrines and tax treatment. Identify:
- State land office / trust-land agency.
- Oil/gas or mining regulator.
- State geological survey.
- State production, permit, well, mine, royalty and lease databases.
- State statutes, administrative code, orders and court decisions.
- State-owned school/trust lands and special constitutional reservations.

State-owned minerals are not automatically searchable in the county deed records alone. Agency lease files, land-office records, board approvals and official unit agreements may be essential.

### 3.3 Tribal and allotted minerals

Tribal trust, restricted, allotted and individually owned Indian mineral interests have distinct federal/tribal jurisdiction, trust administration, approval, leasing, title and probate rules. BIA and relevant tribal records/processes may apply. Do not infer ownership or authority from county records alone. Escalate to qualified counsel and appropriate official records. No outreach is part of this workflow.

## 4. Due-diligence checklist

### A. Parcel identity and jurisdiction
- [ ] State, county, township/meridian/range/section or equivalent, survey/abstract, lot/block and full legal description captured.
- [ ] Map geometry reconciled to the legal description; GIS is treated as locator evidence, not title.
- [ ] Gross acreage source and calculation recorded.
- [ ] Mineral type, depth, formation, seam and geographic scope identified.
- [ ] Land class identified: private, federal, state, tribal, mixed, patented claim, or split estate.
- [ ] Governing state/federal/tribal jurisdiction and date-sensitive law identified.

### B. Ownership and title
- [ ] Root of title/patent/grant identified.
- [ ] Complete relevant grantor/grantee chain researched to current date under applicable title standard.
- [ ] Every reservation, exception, mineral/royalty deed, conveyance and correction captured.
- [ ] Probate, wills, intestacy, trusts, entity succession and marital/community-property questions flagged.
- [ ] Fractional ownership reconciled; arithmetic independently checked.
- [ ] Depth, mineral, formation and acreage limitations modeled separately.
- [ ] Liens, judgments, bankruptcy, tax sales, easements, restrictions and competing claims searched.
- [ ] Recording and execution defects, missing exhibits and ambiguous legal descriptions flagged.
- [ ] Conflicting instruments and unindexed/unavailable periods explicitly listed.
- [ ] No ownership claim elevated to “verified” without qualified title review.

### C. Lease and burdens
- [ ] Current and historical leases located and read in full.
- [ ] Lease parties, authority, scope, primary term, extension and production status captured.
- [ ] Royalty formula, deductions, product streams and payment conditions extracted.
- [ ] Pooling/unitization clauses and limits extracted.
- [ ] Assignments, amendments, ratifications, releases and depth severances traced.
- [ ] ORRIs, NPRIs, production payments and other burdens identified.
- [ ] Shut-in, cessation, continuous operations, Pugh, force majeure and savings clauses analyzed as questions for counsel.
- [ ] Surface-use, water, road, pipeline and reclamation obligations recorded.

### D. Pool / unit / operations
- [ ] Unit/communitization designation, plat, amendments and effective dates found.
- [ ] Subject tract is confirmed within the described unit and correct depth/formation.
- [ ] Tract participation/allocation factor source and version recorded.
- [ ] Well API/lease identifiers, operator, field, reservoir, status and completion interval verified.
- [ ] Production series and reporting lag/correction caveats captured.
- [ ] Plugging, inactive/orphan status, injection/disposal, commingling and regulatory orders checked.

### E. Economic and environmental
- [ ] Production by commodity and month reconciled to regulator/operator source.
- [ ] Price basis, quality/grade, differential, NGL/processing, transport and marketing terms identified.
- [ ] Taxes, deductions, costs and burdens separated by interest type.
- [ ] Decline/remaining reserves assumptions sourced; no unsupported reserve claim.
- [ ] Discount rate, forecast horizon, price deck and sensitivity cases disclosed.
- [ ] Water, surface, access, habitat, reclamation, plugging, subsidence, contamination and liability risks screened.
- [ ] Comparable sales/leases are genuinely comparable and adjusted for date, basin, commodity, depth, production and title quality.

### F. Evidence and governance
- [ ] Every material fact has one or more evidence records.
- [ ] Original document, official URL, instrument number, page, retrieval date and hash retained where lawful.
- [ ] OCR/transcription is marked as derivative and checked against the original.
- [ ] Source authority, completeness, freshness and limitations scored.
- [ ] Calculations are reproducible with inputs and formula version.
- [ ] Uncertainty, contradictions and negative searches are explicit.
- [ ] Independent reviewer and approval state recorded.
- [ ] No external communication or transaction performed.

## 5. Valuation framework (research inputs, not an appraisal)

### 5.1 Interest identification before valuation

Do not value a parcel until the interest being valued is specified:
- Mineral fee / NMA;
- leased mineral royalty;
- nonparticipating royalty;
- overriding royalty;
- working interest / net revenue interest;
- production payment;
- unleased mineral interest;
- federal/state/tribal lease interest; or
- hard-rock/mining claim or royalty interest.

Record exact ownership fraction, acreage basis, depth/mineral scope, lease status, unit participation and burdens. An acreage quote without title and interest definition is not a reliable value.

### 5.2 Core inputs

**Title / legal**
- NMA or equivalent net mineral/claim acres, title confidence, fractional ownership, lease status, royalty decimal, NRI, burdens, depth/formation and term.
- Unit participation, pooling status, lease expiration/extension and any title defects.
- Surface rights, access, competing estates and restrictions.

**Production / reserves**
- Monthly/annual oil, gas, NGL and other commodity volumes.
- Producing well count, age, status, completion interval, field/reservoir and operator.
- Decline curve, downtime, workovers, curtailment, shut-in and plugging probability.
- Independently supportable proved/probable/possible reserve information where available; distinguish operator estimates, regulator data, public filings and third-party engineering.

**Revenue / costs**
- Benchmark and realized commodity prices; quality/transport differentials.
- Royalty decimal / NRI and unit allocation.
- Post-production deductions, gathering, compression, processing, transportation and marketing.
- Severance/ad valorem/property taxes, withholding, suspense, owner-level costs and applicable burdens.
- For working interests: operating expenses, capital, plugging/abandonment, insurance and environmental liabilities.

**Market / risk**
- Comparable arm's-length transactions and date/terms.
- Basin/field liquidity, buyer universe, concentration, commodity outlook.
- Regulatory, environmental, access, water, reclamation, plugging and litigation exposure.
- Discount rate and scenario probabilities with rationale.

### 5.3 Calculation approaches

1. **Income approach / discounted cash flow (DCF):** forecast attributable net cash flow by period and discount to valuation date:
   `PV = Σ [net cash flow_t / (1 + discount_rate)^t]`.
   Forecast must disclose production curve, price deck, decline, downtime, deductions, taxes, burdens, costs, terminal/abandonment assumptions and discount rate.
2. **Market approach:** comparable mineral/royalty transactions, normalized for interest type, NMA, royalty/NRI, production, location, commodity, title, date, lease term and unit status. Avoid mixing $/NMA with $/NRI or gross acreage.
3. **Cost / asset approach:** relevant mainly to certain exploration/mining contexts; geological work, access, permits, infrastructure, development and reclamation liabilities matter. Exploration spend is not automatically recoverable value.

Always provide low/base/high scenarios and sensitivity tables. Report valuation date, currency/units, source dates, uncertainty band, exclusions and whether values are gross or net of liabilities. Do not label a screening estimate as a certified appraisal, reserve report, title opinion, or offer price.

## 6. Risks and red flags

| Risk | Example / detection | Required treatment |
|---|---|---|
| Broken chain | Missing deed, unprobated estate, unexplained fraction | Unresolved; no ownership assertion |
| Ambiguous reservation | “All minerals” vs named minerals/depths; conflicting clauses | Preserve exact text; jurisdictional legal review |
| Fractional drift | Fractions fail to sum, inconsistent acreage, double-counting | Recompute from instrument-by-instrument ledger |
| Probate / heirship | Multiple successors, defective affidavit, missing authority | Flag; state-specific succession review |
| Lease-status uncertainty | Shut-in, cessation, continuous-operations or release ambiguity | Do not declare expired/held by production from production alone |
| Pooling mismatch | Parcel absent from plat, wrong depth, allocation unsupported | Exclude from unit economics until verified |
| Hidden burdens | ORRI, NPRI, production payment, depth limitation | Reconcile burden stack and NRI |
| Production-data error | Lag, corrections, lease-level aggregation, commingling | Store as-of date and reconcile |
| Surface conflict | Mineral access, accommodation, water, roads, damage | Separate surface rights and liabilities |
| Federal/state/tribal overlay | Reserved minerals, trust lands, withdrawn lands | Verify land status with responsible agency |
| Environmental liability | Orphan wells, plugging, spills, reclamation, water | Separate liability from gross resource value |
| Fraud / stale evidence | Forged, altered, duplicate or superseded document | Verify provenance and recording source |
| False precision | Unverified acreage, price or decline assumptions | Range, confidence, explicit unknowns |

## 7. Data sources to verify

Source hierarchy is jurisdiction-dependent. Prefer official primary records; use commercial aggregators only as discovery aids and independently verify all material facts.

### United States / federal
- BLM MLRS and public reports: https://www.blm.gov/services/land-records/mlrs and https://reports.blm.gov/reports/MLRS/
- BLM land records / geospatial: https://www.blm.gov/services/land-records
- BLM oil and gas program / federal mineral framework: https://www.blm.gov/programs/energy-and-minerals/oil-and-gas/about
- BLM mining and minerals categories: https://www.blm.gov/programs/energy-and-minerals/mining-and-minerals/about
- Federal statutes/regulations: U.S. Code, eCFR, Federal Register, agency orders and lease forms.
- GLO Records for original federal land patents, plats and field notes: https://glorecords.blm.gov/
- USGS Mineral Resources Data / USMIN / Mineral Commodity Summaries: https://www.usgs.gov/programs/mineral-resources-program/mineral-resources-data
- EIA for energy production, prices and market context: https://www.eia.gov/
- USGS for nonfuel mineral production, resource, reserve and commodity context.
- BIA and tribal government/tribal land records for trust/restricted interests; jurisdiction-specific process applies.

### State / local
- County clerk/recorder/register of deeds: deed, mineral, royalty, lease, probate, lien, judgment, tax-sale and unit instruments.
- County assessor/treasurer: parcel/tax context only; not conclusive mineral title.
- State land office / school trust land agency: state patents, leases, royalties, pooling and unit approvals.
- State oil/gas/mining regulator: permits, well/mine files, production, plugging, field rules and orders.
- State geological survey: geology, maps, stratigraphy, mineral occurrences and resource assessments.
- State statutes, administrative code, case law and official attorney-general/agency guidance.
- State tax authority: severance, production, ad valorem and royalty tax rules.
- Courts/probate offices and official business/entity registries as relevant.

### Texas-specific discovery set (example only; do not generalize to other states)
- Texas General Land Office Mineral Rights FAQ: https://www.glo.texas.gov/ (FAQ document explains historical grant context and directs later conveyances to county deed records).
- Texas Railroad Commission (RRC) well records: https://www.rrc.texas.gov/oil-and-gas/research-and-statistics/obtaining-commission-records/oil-and-gas-well-records/
- RRC public GIS viewer: https://www.rrc.texas.gov/resource-center/research/gis-viewer
- RRC production / data sets: https://www.rrc.texas.gov/resource-center/research/data-sets-available-for-download/
- RRC royalty FAQ: https://www.rrc.state.tx.us/about-us/faqs/royalties-faq/
- Texas statutes / Natural Resources Code and applicable case law: https://statutes.capitol.texas.gov/
- County clerk official records in the county where the tract lies.

RRC well/production data are not title adjudications. RRC guidance expressly distinguishes its regulatory records from private lease, royalty and property-rights determinations. Texas production reporting is subject to reporting lag and later corrections; oil lease reporting may aggregate multiple wells.

## 8. Jurisdiction matrix and caveats

For every research matter, create a jurisdiction profile with:
- State / county / tribal / federal land status.
- Mineral definition and substance-specific classification.
- Severance and surface-use doctrine.
- Recording act and title-search period/standard.
- Marketable-title, dormant-mineral, adverse-possession and limitations rules.
- Probate, intestacy, marital/community-property and trust rules.
- Lease formation, term, royalty, deductions and release rules.
- Pooling/unitization/compulsory pooling and notice/election rules.
- Federal/state/tribal approval requirements.
- Tax, environmental, reclamation and plugging requirements.
- Primary official sources, effective dates, last-verified date and reviewer.

**Texas is not a proxy for the United States.** Texas historical land grants, Spanish/Mexican grant history, county recording, oil/gas classification, pooling statutes and Railroad Commission scope are distinctive. Other states may apply different rules to mineral definitions, surface use, dormant interests, lease termination, forced pooling, recording and title standards. Offshore, Alaska, federal acquired lands, Indian lands, state trust lands and patented mining claims require separate treatment.

This framework is informational research architecture, not legal advice. It does not establish title, determine lease validity, interpret a specific instrument conclusively, provide a certified appraisal, or replace a title opinion, land survey, reserve report, tax analysis or jurisdiction-qualified counsel.

## 9. Research workflow and evidence quality

1. **Intake:** create case/property record; define target interest, minerals, parcel, jurisdiction, valuation date and research boundary.
2. **Land identity:** normalize legal description; preserve source text; map only as a secondary locator.
3. **Land status:** determine private/federal/state/tribal and split-estate possibilities.
4. **Title discovery:** find root instrument and build instrument-by-instrument chain; never skip a link.
5. **Interest decomposition:** model mineral fee, executive right, royalty, working interest, overrides and surface rights independently.
6. **Lease/unit analysis:** extract clauses and verify recorded unit instruments and regulator/agency orders.
7. **Operations/production:** match wells/mines and reported production to tract/unit/formation using official identifiers.
8. **Economics:** build reproducible inputs and scenario ranges; label estimates and assumptions.
9. **Risk review:** red-team chain, arithmetic, source coverage, jurisdiction and data freshness.
10. **Independent review:** second reviewer reproduces key ownership arithmetic and valuation; unresolved conflicts remain open.
11. **Approval:** GPT prepares; Muse verifies; Zach approves. No merge to main absent separate explicit authorization.

### Evidence quality classes
- **A — Primary authoritative:** recorded instrument, certified/official land status or regulator/agency record, statute/regulation/order.
- **B — Official secondary:** agency FAQ, official map/data portal, government report.
- **C — Reputable secondary:** extension publication, academic work, professional treatise, court commentary.
- **D — Discovery only:** commercial aggregator, broker listing, crowdsourced database, news or search snippet.
- **E — Unverified:** user assertion, OCR without source image, inferred or incomplete record.

Quality is not the same as legal effect. A recorded deed can be primary evidence yet still be defective, superseded, outside the chain, or legally ineffective.

## 10. Research ledger: `heavenzfire.event.v1`

The JSON Schema is in `schemas/heavenzfire.event.v1.mineral-rights.schema.json`.

### Event taxonomy
- `mineral.case.opened`
- `mineral.parcel.identified`
- `mineral.jurisdiction.profiled`
- `mineral.land_status.observed`
- `mineral.instrument.discovered`
- `mineral.instrument.transcribed`
- `mineral.title.link.proposed`
- `mineral.title.conflict.detected`
- `mineral.interest.calculated`
- `mineral.lease.extracted`
- `mineral.unit.identified`
- `mineral.production.observed`
- `mineral.valuation.scenario.created`
- `mineral.risk.flagged`
- `mineral.evidence.reviewed`
- `mineral.case.reviewed`
- `mineral.case.approved`

### Ledger invariants
- Append-only event history; corrections supersede by a new event referencing the prior event.
- Every event has a stable event ID, schema version, event type, event time, recorded time, actor/worker, case ID, jurisdiction and provenance.
- Material factual claims reference one or more evidence IDs; evidence records include source URL/office, instrument or record ID, page/line, retrieval date, source class, file hash and coverage limitations.
- Calculated values include formula/version, units, all input event IDs, precision/rounding and reproducible calculation payload.
- Confidence is explicit and never substitutes for evidence or legal review.
- Unknowns are represented as null plus a reason/status, not zero.
- Separate observed, asserted, inferred, calculated, disputed and legally-reviewed states.
- No PII beyond what is necessary for a lawful research record; restrict sensitive personal data and access.
- Events are immutable; no deletion of adverse findings to improve a result.

### Suggested event envelope
```json
{
  "schema": "heavenzfire.event.v1",
  "event_id": "uuid",
  "event_type": "mineral.instrument.discovered",
  "event_version": 1,
  "occurred_at": "ISO-8601",
  "recorded_at": "ISO-8601",
  "case_id": "case-id",
  "actor": {"worker_id": "W3-4", "role": "researcher", "system": "GPT"},
  "jurisdiction": {"country": "US", "state": "TX", "county": "county-name", "land_class": "private"},
  "subject": {"parcel_id": "parcel-id", "legal_description_ref": "evidence-id"},
  "payload": {},
  "evidence_refs": ["evidence-id"],
  "confidence": {"level": "medium", "basis": ["official-record"], "limitations": []},
  "provenance": {"source_ids": ["source-id"], "method": "manual-review", "tool_version": "w3-4.1"},
  "supersedes": [],
  "integrity": {"content_hash": "sha256:...", "previous_event_hash": null},
  "review": {"status": "pending", "reviewer": null, "reviewed_at": null}
}
```

## 11. Acceptance tests

- [ ] Severed-estate case can represent surface owner and multiple mineral owners separately.
- [ ] Mineral scope can be limited by substance, depth, formation, seam, tract and effective date.
- [ ] Ownership fractions and NMA calculations preserve full precision and detect over-allocation, under-allocation and duplicate interests.
- [ ] Lease royalty, NPRI, ORRI, working interest and NRI cannot be silently interchanged.
- [ ] Pool/unit membership requires an instrument/order and tract/depth/formation match; proximity alone fails.
- [ ] Chain-of-title gaps and contradictory instruments produce unresolved status, not a guessed owner.
- [ ] Negative search results store query, index coverage, date and limitation.
- [ ] Federal/state/tribal land status invokes the correct separate source pathway.
- [ ] Production records retain source, reporting period, retrieval date, corrections and aggregation scope.
- [ ] Valuation requires interest definition, valuation date, units, price/production assumptions and scenario range.
- [ ] Missing values remain null/unknown, never silently zero.
- [ ] Every material claim and calculation is reproducible from evidence references.
- [ ] Append-only correction/supersession behavior is validated.
- [ ] No network action, communication, filing or transaction is part of the workflow.
- [ ] Branch protection: no commit to main; no merge performed.

## 12. Research references

See `sources/README.md` for the curated official-source register and source-specific limitations.
