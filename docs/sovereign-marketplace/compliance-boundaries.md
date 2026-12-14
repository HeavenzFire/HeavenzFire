# Marketplace Compliance and Escrow Boundaries

**Purpose:** product-design guardrails, not a legal opinion or authorization to launch.

## 1. Escrow is a regulated boundary

The marketplace must not describe itself as providing escrow unless qualified counsel confirms the legal classification and the operator has obtained every required license, registration, bond, trust-account arrangement, and operational control in each relevant jurisdiction.

Default architecture: the marketplace does not receive, hold, pool, control, transmit, release, refund, or invest customer funds. It records the parties' agreed terms and redirects them to an appropriately authorized third-party provider. Provider selection must be jurisdiction- and use-case-specific.

A provider integration requires documented due diligence covering:
- legal authorization for the relevant service and jurisdiction;
- custody model and segregation of customer funds;
- safeguarding, reconciliation, insolvency treatment, and audit reports;
- dispute, refund, chargeback, and complaint processes;
- sanctions screening and required AML/KYC responsibilities;
- privacy, data-processing, breach-notification, and retention terms;
- fees, reserves, settlement timing, prohibited business categories, and termination;
- independent security assurance and incident escalation.

Do not imply that a provider's authorization automatically covers the marketplace or every product category.

## 2. Compliance domains to assess

A launch counsel review must map the actual business model, flow of funds, counterparties, products, and operating jurisdictions against at least:

- money transmission, payment services, stored value, e-money, and payment-facilitator rules;
- escrow-specific statutes, licensing, trust-account, and bonding requirements;
- AML, customer due diligence, beneficial ownership, sanctions, and suspicious-activity obligations where applicable;
- consumer protection, unfair/deceptive practices, pricing disclosures, refunds, cancellation, warranties, and marketplace-facilitator obligations;
- sales tax, VAT/GST, information reporting, and seller tax responsibilities;
- privacy, data protection, breach notification, children's privacy, and cross-border data transfer;
- intellectual property, counterfeit goods, digital-content licensing, and notice/takedown procedures;
- product safety, recalls, restricted goods, hazardous materials, export controls, and sanctions;
- accessibility, recordkeeping, and dispute/complaint handling.

Applicability varies. The marketplace must not assume that peer-to-peer labeling or decentralization removes statutory obligations.

## 3. Listing policy gates

Before publication, the policy engine should evaluate:

1. Category eligibility and prohibited/restricted-item rules.
2. Seller eligibility and jurisdiction restrictions.
3. Required disclosures, licenses, age restrictions, and safety information.
4. Intellectual-property and provenance claims.
5. Delivery, cancellation, refund, warranty, and service terms.
6. Export-control and sanctions escalation where applicable.
7. Whether the listing requires manual review or a specialized licensed provider.

A listing must fail closed when a required legal or safety gate is unknown. Use `blocked`, `needs_review`, or `restricted` states with reason codes; do not silently suppress the result.

## 4. Identity and privacy

Collect the minimum information required for the marketplace's own lawful purposes. Where a payment provider must conduct KYC, prefer provider-hosted verification or a narrowly scoped verification result over copying identity documents into marketplace storage. The marketplace must not claim that a DID or pseudonym substitutes for legally required identity verification.

Provide clear notices for data controller/processor roles, purposes, retention, disclosure, user rights, and legal demands. Do not collect sensitive data for reputation scoring. Keep identity verification data separate from public profile and listing data.

## 5. Transaction and settlement states

Marketplace business state and provider money state are separate dimensions.

Suggested business states: `proposed`, `accepted`, `in_fulfillment`, `delivered`, `accepted_by_buyer`, `disputed`, `cancelled`, `complete`.

Provider settlement states may include: `not_started`, `pending_provider`, `authorized`, `captured`, `held_by_provider`, `released_by_provider`, `refunded_by_provider`, `chargeback_open`, `chargeback_closed`, `failed`.

Only authenticated provider evidence may update the provider-state projection. A marketplace participant cannot self-assert `released_by_provider`. Preserve provider reference, event signature/receipt digest, observation time, and verification result. Never store raw card data, bank credentials, seed phrases, or provider secrets in marketplace events.

## 6. Ledger accounting boundary

The event ledger is an operational audit log, not a general ledger, payment network, custody record, or proof of solvency. If accounting entries are later required, define a separate double-entry ledger with an independently reviewed chart of accounts, reconciliation, controls, and audit trail. Never represent a marketplace event as a debit/credit or as proof of funds held.

## 7. Launch blockers

No public transactional launch until all are closed:

- jurisdiction-by-jurisdiction legal classification memo;
- approved prohibited/restricted goods policy and enforcement process;
- approved provider contracts and authorization verification;
- documented consumer disclosures and refund/dispute policy;
- privacy impact assessment, data map, retention schedule, and incident plan;
- security threat model, penetration test, and key-management review;
- tax reporting and seller onboarding responsibilities;
- accessibility review and user support escalation;
- independent approval of all claims about escrow, insurance, buyer protection, and seller verification.

## 8. Explicit exclusions

This worker delivers architecture only. It does not implement payment APIs, create provider accounts, open escrow, move funds, collect identity documents, perform KYC/AML, screen real users, issue legal opinions, or authorize commerce. Those require separate owners, contracts, controls, and approvals.
