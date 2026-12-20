# Great Work digital product and storefront plan

**Prepared:** 2026-12-20  
**Owner:** Zachary Dakota Hulse (HeavenzFire)  
**Repository:** `HeavenzFire/HeavenzFire`  
**Branch:** `feat/ai-registry-bus-2026-12-20`  
**Status:** Internal planning specification only — not a launch authorization  
**Verified revenue:** $0.00 in the reviewed repository evidence  
**External-action boundary:** No spending, account changes, checkout activation, publication, customer contact, outreach, or payment requests. No merges or main-branch writes.

## 1. Executive correction

The earlier Lane 6 draft proposed a $19/$49/$99/$249/$750–$1,500 product ladder and a 70/30 Rod split. Those figures were brainstorming assumptions, not researched market prices, accepted partner terms, or verified economics. They are withdrawn as recommendations.

The repository already contains a **quote-first commerce foundation** at `programs/sovereign-ai-pilot/`. It is not a live digital-download store:

- Four service offers exist in `src/catalog.mjs`; each is draft, quote-priced, and unapproved.
- The static store displays those offers and exports a local quote draft.
- The price engine requires integer cents and explicit approval.
- The checkout evaluator is readiness-only; it does not contact a merchant, create a payment session, or charge.
- The package README says it is not for live sales.
- The store's source-level CSP and tests restrict outbound connections and form submission. This is not packet-capture proof of zero egress and is not a deployed security assessment.

**Decision:** Do not duplicate or replace that foundation. Define a separate, self-contained downloadable product first. Keep it out of the existing commercial catalog until its contents, rights, support scope, tax treatment, price, and owner approval are settled.

## 2. Product definition

**Working title:** Great Work — Offline Operations & Resilience Kit

**Customer outcome:** Help a small organization document one important workflow, identify operational failure points, set human approval boundaries, and establish a practical recovery checklist using files the customer can retain and edit locally.

**Target customer hypothesis:** Owner-operated and small professional-service businesses that need better operating documentation but do not want to buy a hosted platform or adopt a complex AI system.

This is a hypothesis, not evidence of demand. Do not imply that a customer will save a particular percentage, eliminate errors, become compliant, or earn passive income.

### Minimum viable product (MVP) contents

The first paid version must contain usable source files, not just a promotional PDF:

1. `START-HERE.md` — purpose, audience, limitations, version and offline use.
2. `workflow-map.md` — blank workflow map with an example clearly labeled synthetic.
3. `risk-and-bottleneck-register.csv` — editable fields for failure mode, evidence, impact, owner, mitigation and review date.
4. `human-approval-gates.md` — decision rights, approval thresholds, abstain/escalate rules and audit notes.
5. `continuity-checklist.md` — backup, restore, outage and manual fallback checklist.
6. `weekly-operations-review.md` — a repeatable review worksheet.
7. `roi-and-unit-economics.xlsx` or a plain CSV alternative — formulas and clearly separated user inputs; no prefilled revenue claims.
8. `LICENSE-AND-USE.md` — permitted use, redistribution restrictions if selected, warranty disclaimer and support boundary, subject to legal review.
9. `CHANGELOG.md` and `SHA256SUMS.txt` — version history and file-integrity manifest.

**Acceptance tests for the MVP**

- Every advertised file is present and opens in at least one documented application.
- CSV files parse with headers and stable column names.
- Spreadsheet formulas are checked against hand-calculated fixtures; if spreadsheet generation is not ready, ship CSV formulas/instructions instead.
- Example data is synthetic and labeled; no customer, employee, patient or confidential data is included.
- All links in the guide are valid or explicitly marked as external references.
- A reviewer unfamiliar with the project can complete the workflow map and recovery checklist using only the supplied instructions.
- The package can be extracted and used offline.
- No telemetry, analytics, tracking pixels, remote fonts, external scripts, automatic update checks or phone-home code is included.
- A file inventory and checksum verification pass.

Do not describe the product as an AI agent, compliance package, security certification, managed backup service, or guaranteed resilience outcome. It is an editable operations toolkit.

## 3. Product ladder — gates before prices

The earlier numeric price ladder is not supported by customer research. Keep the ladder as product-scope hypotheses only; all prices remain unset until Zach approves a price schedule.

| Stage | Offer concept | Required proof before advancing |
|---|---|---|
| Preview | Public sample pages and two sample worksheets | Owner-approved public copy; no publication yet |
| Starter | Single workflow and continuity worksheet pack | MVP files complete, tested, license reviewed |
| Complete | Full Offline Operations & Resilience Kit | Usability review, versioned ZIP, support policy |
| Team | Multi-workflow templates and team handoff guide | Evidence that teams need these additions; permissions/licensing review |
| Assisted setup | Fixed-scope help adapting the kit | Separate service scope, measured delivery time, terms and capacity |
| Professional services | Existing Great Work Reliability Audit / System Resilience Testing | Keep separate from the downloadable product; written scope and customer authorization |

The existing service catalog is not the digital-product ladder. Do not silently add digital downloads to the service catalog or assign prices to its four quote-first offers.

## 4. Storefront and fulfillment plan

### Current repository state

The existing `programs/sovereign-ai-pilot/store/` is a local scope-draft interface, not a functioning storefront. It has no merchant connection, customer checkout, payment capture, automatic delivery, hosted deployment, or approved product prices. Its quote export is marked `DRAFT_NOT_SENT`, `transmitted:false`, and `paymentSessionCreated:false`.

The store's HTML meta CSP includes `connect-src 'none'` and `form-action 'none'`; the source tests check for no third-party assets, network APIs, analytics, or persistent browser storage. `frame-ancestors` must be set as an HTTP response header by a future host; the current source file correctly documents that limitation. Do not claim deployed zero-egress or clickjacking protection without independent inspection of an actual deployment.

### Preferred build sequence

1. **Offline package first:** produce and test the ZIP locally. No storefront or payment provider is required to validate file quality.
2. **Local product page preview:** add product copy and a local-only product detail view only after the product is real. Keep current quote-first services intact.
3. **Delivery design:** specify a versioned artifact, download expiry/reissue rules, receipt fields, refund handling and support contact before selecting a provider.
4. **Provider evaluation:** compare fees, payout timing, refunds, chargebacks, tax handling, data processing, exportability and account requirements. No provider is selected by this plan.
5. **Integration design:** only after separate explicit approval, implement server-side price authority, webhook signature verification, idempotency, replay protection, refunds, reconciliation and secret management.
6. **Pre-launch test:** use provider sandbox/test mode, synthetic orders and test credentials only; never use real charges during testing.
7. **Launch:** requires separate explicit owner authorization. This document does not grant it.

### Fulfillment requirements

- Deliver a versioned ZIP with a checksum manifest.
- Keep a canonical release copy and changelog.
- Make re-download/reissue rules explicit.
- Do not collect more customer information than required for payment, delivery, support, accounting and legal obligations.
- Do not place payment details, credentials, customer files or personal data in Git.
- Never promise permanent hosting or indefinite download availability until an operational owner and backup process exist.
- If using a marketplace, disclose its data collection and fees; the product's no-telemetry design does not mean the payment or marketplace provider collects no data.

## 5. Support burden and service boundary

The digital product should be self-service by default. Support is not unlimited consulting.

| Request type | Included in base product? | Operating rule |
|---|---|---|
| Download/access issue | Yes, bounded | Reissue or troubleshoot the purchased artifact |
| Clarification of an included worksheet | Yes, bounded | Answer against published documentation |
| Defect in supplied file/formula | Yes | Log, reproduce, fix and version |
| Customer-specific workflow design | No | Separate scoped service |
| Installation or integration | No | Separate quote and authorization |
| Legal, tax, security or compliance opinion | No | Refer to qualified professional |
| Custom development | No | Separate written scope |

Record actual support minutes per order, defect rate, refund rate, reissue rate and update hours. A product is not passive if owner support and maintenance consume the margin.

## 6. Unit-economics worksheet

Use actual provider statements and time logs. Do not hard-code a provider fee or refund rate as if it were verified.

### Per-order calculation

- Gross product receipts, excluding separately collected sales tax.
- Less refunds and chargebacks actually incurred.
- Less actual payment/marketplace fees.
- Less variable delivery, storage or support-tool costs.
- Less support labor: support minutes ÷ 60 × approved internal hourly cost.
- Less per-sale license/royalty costs, if any.
- Less attributable acquisition cost per order.
- Result: **contribution per order before fixed overhead and taxes**.

### Period calculation

- Total contribution from all completed orders.
- Less fixed operating expenses.
- Less separately recorded owner labor not already allocated per order.
- Less required reserves and other properly classified costs.
- Result: operating result before income taxes, subject to the accounting method and professional review.

### Break-even rule

If contribution per order is positive:

`Break-even orders = ceiling(monthly fixed costs / contribution per order)`

If contribution per order is zero or negative, there is no finite sales-volume break-even under those assumptions. Do not divide by zero, present a negative break-even quantity, or imply scale fixes a loss-making unit.

### Required ledger fields

`period, sku, orders_paid, gross_collected, sales_tax_collected, refunds, chargebacks, processor_fees, marketplace_fees, delivery_cost, support_minutes, support_labor_cost, acquisition_cost, license_cost, fixed_cost_allocation, contribution, owner_hours, source_record_id`.

Reconcile every paid order to the processor record and the delivery record. Count revenue only when funds have cleared and are reconciled. Keep tax collected separate from revenue. Report gross, refunds, fees and net separately.

### Metrics that determine whether it is low-maintenance

- Contribution per order and contribution margin.
- Refund and chargeback rate.
- Support minutes per order.
- Defect and reissue rate.
- Owner hours per 100 orders.
- Update hours per release.
- Customer acquisition cost.
- Repeat purchase rate, only if repeat purchases are actually recorded.

Until real sales, costs and owner hours exist, passive income remains **hypothesis 0**. No sales forecast is authorized by this plan.

## 7. Rod collaboration — term-sheet framework

**Not legal advice. Not an offer, signed agreement, partnership formation, equity grant or authority to act.** Rod is a prospective collaborator in the income venture, not a buyer of the product. No commitment or contribution from Rod is assumed.

### Choose the economic model only after responsibilities are agreed

| Model | Structure | When it may fit | Main caution |
|---|---|---|---|
| Task-based compensation | Agreed fixed fee per accepted deliverable | Rod performs defined, measurable work | Requires an approved budget and payment capacity |
| Product-specific revenue share | Agreed percentage of a defined product's collected receipts or contribution | Rod contributes ongoing distribution, support or operations | Define refunds, fees, labor, reserves, reporting and tax treatment |
| Profit share | Agreed percentage of contractually defined distributable profit | Both parties share continuing business responsibilities and risk | Legal/tax classification and authority need professional review |
| Equity/ownership | Formal ownership in a defined legal entity | Both parties intend durable ownership and governance | Do not grant informally; requires entity, valuation, tax and legal work |
| License/royalty | Payment for specified use of identified IP | One party licenses existing IP to the venture | Define scope, territory, term, sublicensing, derivative works and termination |

Do not preselect 70/30 or 50/50. First document actual time, responsibilities, cash/property contributions, decision rights, IP contributions and risk. Compare alternatives using a written contribution ledger. A revenue share is not automatically the same thing as equity, ownership or a partnership.

### Discussion term sheet

**Parties:** Zachary Dakota Hulse ("Zach") and Rod [full legal name to be supplied by the parties].

**Venture/product:** Great Work — Offline Operations & Resilience Kit. Any additional product requires written inclusion.

**Purpose:** Define whether the collaboration is a limited project, product-specific revenue share, license or ownership venture. No relationship type is assumed by this draft.

**Roles:** List each person's deliverables, time expectations, decision authority, support duties and acceptance criteria. Unassigned duties remain unassigned.

**Compensation:** Select one model above. Define the calculation base, percentage or fee, payment timing, refunds, chargebacks, taxes, reserves, reporting and treatment of unpaid invoices. No guaranteed payment or income.

**Expenses:** No spend, reimbursement, debt or subscription without prior written approval identifying amount, purpose and payer. Keep receipts. No one may bind the other party or the venture without express authority.

**Pre-existing IP:** Each party retains all pre-existing code, templates, marks, documentation, know-how and other IP. Identify any material licensed into the project in a schedule.

**New IP:** Before collaborative work begins, specify whether each deliverable is owned by its author, assigned to a named entity, or licensed to the venture. State rights to modify, distribute, sublicense and create derivative works. No implied transfer of Zach's existing HeavenzFire technology or Rod's pre-existing material.

**Brand and domain:** Ownership and administrative control of "Great Work" names, marks, domains and storefront assets must be expressly assigned or licensed in writing. No registration or account change is authorized here.

**Customer and privacy duties:** Use customer data only for documented fulfillment, support, security, accounting and legal duties. No sale of customer data, advertising trackers or unnecessary analytics. Define access, retention, deletion, incident reporting and return of customer materials.

**Books and inspection:** Maintain a separate ledger for this product. Reconcile monthly. Both parties receive the agreed reports and reasonable supporting records. No undocumented withdrawals.

**Decision rights:** Specify which routine actions each person may take and which require unanimous written approval, including pricing, expenses, refunds outside policy, new products, provider selection, public statements, IP licensing, borrowing, hiring and changes to this term sheet.

**Term and exit:** Define start date, review date, termination notice, cure period, open customer obligations, final accounting, refunds, IP/license survival, access revocation and treatment of unfinished work. A buyout formula must be agreed before any ownership interest is granted.

**Disputes and governing law:** To be completed by Texas counsel in the final agreement.

**Tax and entity:** Do not assume a profit split avoids partnership treatment or tax filings. The IRS describes a partnership as a relationship in which two or more people carry on a trade or business and share profits/losses; federal partnership reporting and partner-level tax consequences may apply. Confirm the actual arrangement and legal entity with a Texas attorney and tax professional before operating or distributing funds.

**Signatures:** This framework is non-binding until converted into a final agreement reviewed and signed by all parties.

## 8. Legal and tax verification gates

- The IRS explains that partnership income generally passes through to partners, and partners may have to report their distributive share whether or not cash was distributed. A partnership generally files Form 1065 and furnishes Schedule K-1. The actual treatment depends on the facts and entity classification.
- Texas sales-tax treatment must be determined by what is actually sold. Texas Tax Code §151.010 states that changing a taxable item's form to electronic does not by itself change its tax status. Texas Comptroller guidance also identifies certain data-processing services as taxable. Do not assume a downloadable file, hosted software, data-processing service, and professional service all receive identical treatment.
- Before pricing or launch, obtain a product-specific Texas sales-tax classification, determine registration/collection duties, and review federal/state income-tax and entity obligations.
- Do not use the Rod template to form an informal general partnership by conduct. Have counsel review the intended structure and the parties' actual conduct.
- Do not promise refunds, warranties, compliance, or service levels that have not been legally and operationally reviewed.

Official references:
- IRS, Partnerships: https://www.irs.gov/businesses/partnerships
- IRS Publication 541: https://www.irs.gov/publications/p541
- Texas Tax Code Chapter 151: https://tcss.legis.texas.gov/Docs/TX/htm/TX.151.htm
- Texas Comptroller, Taxable Services: https://comptroller.texas.gov/taxes/publications/96-259.php

## 9. Stage gates

| Gate | Required evidence | State until passed |
|---|---|---|
| Product definition | Owner-approved contents, audience and exclusions | Planning |
| Build | Complete files and version manifest | Not saleable |
| QA | Offline usability, file integrity and formula fixtures | Not saleable |
| Rights | License, third-party asset and IP review | Blocked |
| Economics | Real cost inputs and support-time model | Price unset |
| Tax/legal | Product-specific classification and reviewed terms | Blocked |
| Partner | Written roles, compensation model and signed final agreement if needed | Rod terms unagreed |
| Store | Tested delivery, privacy review, provider and reconciliation design | Not live |
| Launch | Separate explicit owner approval | Not authorized |

## 10. Evidence ledger

### Verified (+1)

- The branch contains a quote-first commerce foundation with four draft offers.
- The four catalog prices are null and marked unapproved.
- The pricing engine uses integer-cent validation and explicit approval references.
- The checkout evaluator is readiness-only and returns no payment-session or charge side effects.
- The local store's source and security tests encode restrictions on outbound connections, form submission, third-party assets, analytics and persistent browser storage.
- The store documentation states that HTTP response headers are still required for frame-ancestor protection.
- The prior $39.28 example from the earlier Lane 6 answer is arithmetically correct under its stated assumptions only; it is not verified profit or a valid current price.

### Unknown (0)

- Demand, willingness to pay, conversion, refunds, support minutes and repeat purchases.
- The correct product price and tax treatment.
- Whether any storefront host/provider is suitable.
- Whether a deployable zero-egress claim holds under packet capture.
- Rod's identity details, accepted role, contributions, availability and preferred compensation.
- The final legal entity, ownership structure, IP allocation and agreement.
- Actual payment access, fees, payout eligibility and cleared revenue.
- Whether any MVP product files have been created, packaged and tested.

### Blocked / negative (-1)

- No verified digital-product sales or recurring/passive income.
- No approved price schedule.
- No payment provider or merchant integration.
- No live storefront or automatic digital fulfillment.
- No signed Rod agreement.
- No launch, public listing, customer contact or commercial claim authorized.
- The earlier numeric product ladder and 70/30 split are unsupported and must not be presented as validated recommendations.

## 11. Next single action

Build the offline MVP contents listed in Section 2 as local files, then run the acceptance checklist with synthetic examples. Do not add prices, connect a merchant, publish, contact customers or change the existing catalog during that build.

**Evidence boundary:** This document is a repository planning artifact. It does not claim the MVP exists, that the product is commercially validated, or that any test was executed by this authoring step.
