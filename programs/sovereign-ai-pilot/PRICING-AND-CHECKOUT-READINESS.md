# Pricing and Checkout Readiness Record

**Record:** HF-G5-MONEY-LAYER-2026-12-13  
**State:** DRAFT / BLOCKED FOR LIVE COMMERCE  
**Authority:** Owner approval required; no payment or publication authority is delegated by this record.

## Current commercial definition

| Offer | Pricing model | Approved price | Sale status |
|---|---|---:|---|
| Sovereign AI Pilot | Scoped quote | Not set | Draft |
| Great Work Reliability Audit | Scoped quote | Not set | Draft |
| Unified Mesh Offline Bridge | Scoped quote | Not set | Draft |
| System Resilience Testing | Scoped quote | Not set | Draft |

A quote-first model is intentional until delivery capacity, boundaries, acceptance criteria, and pricing are approved. No fabricated price points, discounts, conversion claims, or revenue projections are included.

## Readiness matrix

| Capability | Implemented here | Evidence / limitation |
|---|---|---|
| Offer catalog | Yes | src/catalog.mjs; four immutable draft offers |
| Integer-cent pricing engine | Yes | src/pricing.mjs; refuses floats, negative values, missing approvals |
| Unpriced state | Yes | Null amount; never silently treated as $0 |
| Quote draft | Yes | createQuoteDraft; explicit DRAFT_NOT_SENT |
| Local store UI | Yes | store/index.html; local selections and JSON export |
| Telemetry / tracking | Not present by design | CSP connect-src none blocks script-initiated API calls; no third-party scripts/assets; no packet-capture egress test claimed |
| Merchant integration | No | No provider selected or authorized |
| Payment session / charge | No | Explicitly absent; evaluator does not call providers |
| Tax / invoicing / refund operations | No | Policy and legal review outstanding |
| Publication / outreach | No | Requires Zach's separate approval |

## Approval contract refinement

The checkout review approval is scoped to the exact selected offer IDs, must use
`checkout-integration-review`, include a non-empty reference, and have a valid future
expiry checked against an injected safe-integer clock. This narrows accidental reuse
across actions, quote scopes, or expired approvals. It does not authenticate the
approver or create a payment authorization token. The evaluator remains a manual
integration-readiness check only.

## Fail-closed rules

1. Missing or incomplete prices block readiness.
2. A price is valid only as a non-negative safe integer number of cents with explicit per-offer approval.
3. The schedule must declare USD, approvalStatus approved, and a non-empty approval reference.
4. Merchant integration must be explicitly enabled and name a provider.
5. Human approval must be explicitly true and referenceable.
6. Passing these checks produces only READY_FOR_MANUAL_INTEGRATION_REVIEW; it never initiates a transaction.

## Owner decisions still required

- Approve or revise the four offer definitions and the scope of each deliverable.
- Set prices and define how custom scope, third-party costs, taxes, and change requests are handled.
- Approve terms, privacy wording, refund/cancellation rules, service-level language, and jurisdictional requirements.
- Select a payment provider and explicitly authorize any merchant integration.
- Approve the exact storefront publication target and customer communication channel.

## Evidence protocol

Run npm test and npm run check from this directory. Record the commit SHA, Node version, exact test totals, and CI run URL when available. Do not describe a local test pass as independent security certification or payment-provider validation.
