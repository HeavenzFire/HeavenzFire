# Sovereign Payments Architecture & Compliance Reality

**Worker W5-6 · Design only · United States baseline · 2026-12-14**

This is engineering architecture, not legal advice or a licensing determination. Actual obligations depend on the legal entity, customer relationship, contracts, funds flow, product behavior, states/countries, and provider arrangements.

## 1. Recommended operating model

HeavenzFire should begin as a software/service provider using a regulated third-party processor, not as the party receiving, holding, pooling, or transmitting customer funds.

Preferred funds flow:

Payer → provider-hosted checkout → acquiring/payment provider → settlement through provider/banking rails → merchant's own account.

HeavenzFire receives only opaque provider identifiers, status events, limited transaction metadata, and settlement/reconciliation reports. It does not receive or control the funds. Contracts must match the actual flow; labels such as agent, platform, marketplace, or software provider do not decide regulatory status.

Avoid marketplace split-payments, submerchant onboarding, pooled balances, delayed payouts, stored value, and user-to-user transfers until separately analyzed and approved.

## 2. U.S. compliance and licensing reality

| Area | Reality / design consequence |
|---|---|
| FinCEN / BSA | A business engaged in money transmission may be an MSB under 31 CFR 1010.100(ff); covered MSBs generally have FinCEN registration and BSA program obligations. Registration is not a license or endorsement. |
| Payment processor exemption | The regulatory payment-processor exclusion is fact-specific. FinCEN guidance describes conditions including facilitating payment for goods/services, using qualifying clearance/settlement systems, and operating under agreements with the seller/creditor. Do not assume it applies to arbitrary transfers or a marketplace model. |
| State money-transmitter licensing | States have separate definitions, exemptions, licensing, net-worth/bonding, permissible-investment, reporting, and examination regimes. Federal MSB analysis does not answer state licensing. Build a jurisdiction-by-jurisdiction matrix with counsel before accepting or transmitting funds. |
| ACH / Nacha | If the business becomes an Originator, Third-Party Service Provider, or Third-Party Sender, role-specific agreements, risk assessments, audits, registration/disclosure, security, returns and fraud-monitoring rules may apply. The ODFI relationship is central. |
| Cards / PCI DSS | Outsourcing card entry to provider-hosted checkout can reduce exposure, but PCI DSS can still apply to a service provider that impacts payment-account security or the CDE. Confirm scope with acquirer/provider and a qualified assessor. |
| Consumer protection | Depending on product and role, review EFTA/Regulation E, card-network rules, state consumer laws, refund/cancellation disclosures, error resolution, receipts, recurring-payment consent, and complaint handling. |
| Sanctions / OFAC | Determine which party screens customers, merchants, counterparties and transactions; define escalation, blocking/rejection and recordkeeping responsibilities contractually. The processor alone does not necessarily resolve every obligation. |
| Privacy / security | Minimize personal data; document purpose, retention, deletion, access, incident response, vendor/subprocessor controls, and applicable federal/state privacy and breach-notification requirements. |
| Tax / reporting | Determine merchant-of-record status, sales/use tax, information reporting, and any platform-facilitator duties based on actual structure and jurisdictions. |

### FinCEN payment processor exclusion — caution

FinCEN's published guidance describes a narrow fact pattern involving payment for goods/services (not money transmission itself), qualifying clearance and settlement systems, and formal agreements with the seller/creditor. A different flow, disbursement method, or customer relationship can change the result. Obtain a written analysis from qualified counsel for the precise funds flow.

### ACH role caution

A Third-Party Sender is not simply any app that mentions ACH. The role depends on how entries are originated and the contractual chain to the ODFI. If that role applies, Nacha materials describe registration, risk-assessment, audit, agreement and nested-sender responsibilities. Do not originate ACH entries from this worker.

## 3. Component boundaries

- PaymentIntent (future): a request record, not money and not a balance. It must have expiry, currency, amount in integer minor units, purpose, payer/merchant references, policy decision and idempotency key.
- Policy gate: deterministic ALLOW/DENY/ABSTAIN. Deny by default when jurisdiction, consent, provider state, limits, identity, sanctions status, or legal role is unresolved.
- Provider adapter: maps internal intent metadata to a provider API in a later, separately approved implementation. No provider-specific credentials or API calls in this design.
- Webhook intake (future): signature verification, replay window, event deduplication, strict schema validation, and asynchronous processing. Treat callbacks as claims to verify against provider state.
- Ledger: immutable journal, balanced debits/credits, append-only corrections, explicit pending/clearing/settled accounts, and no direct balance mutation.
- Reconciliation: compare independent provider settlement reports and bank statements. Exceptions remain visible and unresolved until reviewed.
- Audit/evidence: record actor, policy version, provider reference, timestamps, correlation/idempotency IDs, and cryptographic integrity metadata without secrets or unnecessary PII.

## 4. Ledger invariants

1. Every posted journal transaction balances per currency: total debits = total credits.
2. Amounts are integer minor units; never binary floating point.
3. Currency is explicit on every line; no implicit FX conversion.
4. Posted entries are immutable. Corrections use linked reversing/adjusting entries.
5. Authorization is not capture; capture is not settlement; settlement is not payout.
6. Duplicate provider events cannot duplicate ledger postings.
7. Pending, disputed, refunded, reversed and chargeback states remain distinct.
8. No customer funds are represented as HeavenzFire-held balances in the initial model.
9. Ledger entries must be reproducible from retained evidence and policy versions.
10. No raw card or bank credentials in event payloads, logs, fixtures, or exports.

## 5. Provider adapter governance

Zach owns provider selection, account ownership, merchant underwriting, contracts, pricing, credentials, production secrets, webhook endpoints/domains, payout destinations, risk settings, and production enablement.

Adapter registry should contain only non-secret metadata:
- provider ID and adapter version;
- supported methods/currencies/countries (verified against contract);
- mode: disabled, sandbox, or production-approved;
- owner approval reference and review date;
- PCI responsibility matrix / shared responsibility record;
- webhook verification method identifier (never the secret);
- documented data fields, retention, and failure semantics.

A provider cannot become production-enabled through configuration alone. Require explicit Zach approval plus compliance and security evidence.

## 6. Security and failure model

- Separate development, sandbox and production credentials; production credentials never enter this repository.
- Least privilege, short-lived secrets, rotation, access logs and emergency revocation.
- Signed webhook verification; constant-time comparison; timestamp tolerance; replay/idempotency protection.
- Rate limits and amount/currency/merchant allowlists.
- No card data in analytics, crash reports, traces or event bus.
- Fail closed on signature errors, duplicate conflicts, unknown provider status, policy uncertainty, and ledger imbalance.
- Human review for refunds, disputes, payout changes, sanctions hits, reconciliation breaks, and account/beneficiary changes.
- Maintain backups, tested restore, incident runbooks and provider outage/degraded-mode procedures.

## 7. Release sequence

**R0 — Design only (this branch):** architecture, compliance map, adapter governance contract, event schema. No payment execution.

**R1 — Non-executable simulator:** deterministic fixtures for policy decisions, ledger balancing, idempotency and reconciliation. No external network calls or real credentials.

**R2 — Provider sandbox:** only after Zach chooses provider and signs off on scope; use provider-issued test credentials, no real funds.

**R3 — Production readiness:** legal opinions/licensing, bank and processor approvals, PCI assessment, operational controls, monitoring and incident drills.

**R4 — Production activation:** separate explicit Zach authorization, separate change review and deployment. Not authorized by this worker.
