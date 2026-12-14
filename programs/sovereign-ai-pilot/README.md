# Sovereign AI Pilot + Great Work Store Foundation

**Status: BUILD FOUNDATION / NOT FOR LIVE SALES.** This package creates a quote-first catalog and a local-only scope-draft experience. It does not take payments, send quote requests, publish offers, collect customer details, or claim that the service is production-certified.

## Offers represented

1. **Sovereign AI Pilot** — discovery, threat/privacy/data-flow review, bounded pilot plan, measured validation, and handoff.
2. **Great Work Reliability Audit** — scope/dependency map, failure and recovery review, remediation register, reproducible test evidence.
3. **Unified Mesh Offline Bridge** — environment review, local-first architecture proposal, connectivity/recovery plan, operator handoff.
4. **System Resilience Testing** — permissioned scope, controlled scenarios, measured latency/error/recovery, reproducible findings.

These are draft product definitions derived from the currently documented project direction. Scope, delivery capacity, support commitments, warranties, customer eligibility, and final acceptance criteria still require owner approval.

## Pricing policy

- Currency baseline: USD.
- All live catalog prices are null, never zero. This prevents an unset price from being misrepresented as a free offer.
- The pricing engine accepts integer cents only; no floating-point monetary arithmetic.
- A price schedule must be complete, explicitly approved, and carry a non-empty approval reference before the evaluator can report readiness.
- No prices have been supplied or approved in this change. No dollar amount is being proposed as an approved commercial price.
- Quotes remain drafts. Tax, refunds, cancellations, invoicing, discounts, recurring billing, and third-party expenses are not calculated or represented as settled policy.

## Checkout boundary

The checkout readiness evaluator never calls a merchant API or creates a payment session. Even its all-gates-satisfied result is READY_FOR_MANUAL_INTEGRATION_REVIEW, not permission to charge. A production integration would still need an explicit owner-approved provider, signed/traceable approval, server-side price verification, idempotency, webhook signature validation, refund/cancellation handling, tax/legal review, secret management, and a tested reconciliation process.

The static store sets connect-src none and form-action none in its meta CSP, uses no third-party assets, analytics, tracking pixels, or network-backed submit controls. Frame-ancestor protection cannot be set through a meta CSP and therefore remains a hosting-header requirement; see store/SECURITY-HEADERS.md. The GitHub source link is ordinary navigation and is followed only when clicked. Selections exist only in the current browser tab. The export action creates a local JSON draft; it does not transmit it. These are source-level controls and tests, not packet-capture proof of zero egress.

## Run and test

Requires Node.js 18+; no third-party dependencies.

    npm test
    npm run check

Serve the store directory from a static local web server to preview the page. Opening index.html directly may work in modern browsers, but module loading restrictions vary by browser.

## Cross-component verification (Agent G7)

G5 independently inspected Agent G7's companion-safety policy on PR #319, commit
`4a94c46959fcf6695b03365dfbc786e442fac08d`. GitHub Actions run
[#49190080923](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49190080923)
executed 21/21 unit tests successfully in 0.049 seconds and completed compileall.
A post-job cleanup warning reported that the repository's `planetary-mesh-global`
submodule has no URL in `.gitmodules`; the policy-test step itself passed.
G7's own README correctly limits the claim to a policy library and requires downstream
applications to invoke the gates.

G5 adopts the same fail-closed, explicit-evidence principle: checkout review approvals
must name the exact action, match the quote's unique offer-ID scope, include a reference,
and remain unexpired under an injected clock. This is structural validation only.
Approval values are caller-supplied and are not cryptographically authenticated here;
the evaluator cannot activate payments.

## Readiness gates before launch

- [ ] Zach approves the exact offer names, deliverables, exclusions, and acceptance criteria.
- [ ] Zach approves a complete USD price schedule and approval reference.
- [ ] Legal/business review approves terms, privacy notice, cancellation/refund policy, tax treatment, and customer eligibility.
- [ ] A payment provider and merchant account are selected and explicitly authorized.
- [ ] A server-side integration is implemented; client-side prices are never authoritative.
- [ ] Payment webhooks are signature-verified, replay-resistant, and idempotent.
- [ ] Checkout, failure, cancellation, refund, reconciliation, and duplicate-submit tests pass in provider sandbox.
- [ ] Accessibility, mobile, browser, and security reviews pass.
- [ ] Zach explicitly approves any publication, email, customer outreach, live payment activation, or charge.

## Scope boundary

This package is not a payment gateway, merchant account, hosted website, published storefront, tax engine, invoicing system, or certification. No live customer data or secrets belong in this directory.
