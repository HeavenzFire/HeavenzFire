# HeavenzFire Sovereign Payments — W5-6

**Status:** design-only. No payment execution, collection, settlement, custody, payout, refunds, or live processor credentials are implemented.

## Mission

Provide a local-first, provider-independent payment control plane for lawful HeavenzFire services while keeping regulated money movement with appropriately authorized banks and payment providers. The core owns policy, intent metadata, an auditable double-entry ledger model, reconciliation evidence, and provider-neutral contracts. It does not become a bank, wallet custodian, card processor, money transmitter, or stored-value issuer by implication.

## Non-negotiable boundary

- No transactions or live payment endpoints in this worker.
- No PAN, CVV, PIN, bank-login credentials, raw account/routing numbers, or authentication secrets in the core or event ledger.
- Processor credentials, merchant accounts, contracts, pricing, risk limits, production enablement, and provider selection remain under Zach's ownership and explicit approval.
- Provider adapters are disabled design contracts until Zach authorizes a provider, confirms contracts and regulatory roles, and completes security/compliance review.
- Never treat a processor's availability or a FinCEN exemption as a substitute for legal analysis or state licensing review.
- No ads, telemetry, behavioral tracking, data resale, or third-party enrichment in the core.

## Architecture

1. Client/service surface: future quote and non-executable intent metadata; never handles card/bank secrets.
2. Policy gate: consent, amount/currency bounds, jurisdiction, provider enablement, idempotency, risk holds, human approval. Default DENY; unresolved legal/compliance facts produce ABSTAIN.
3. Orchestrator: maps validated intents to a Zach-approved adapter. This worker defines no transaction execution.
4. Provider adapter boundary: provider-specific integration is a later separately approved implementation. Credentials are injected by an owner-controlled secret manager; never committed or copied to events.
5. Ledger: immutable, append-only, double-entry journal. Pending, authorized, captured, settled, refunded and disputed are distinct states.
6. Reconciliation: compares provider/bank statements with ledger entries and produces visible exceptions.
7. Evidence: heavenzfire.event.v1 envelopes carry correlation, idempotency, provenance, policy decisions and schema version.

## Suggested first release boundary

Start with hosted checkout / redirect or provider-hosted fields, where the provider collects payment credentials directly. Keep HeavenzFire out of the cardholder-data path where feasible. This reduces exposure but does not automatically remove PCI DSS obligations: service providers that can impact payment-account security can remain in scope.

## Documents

- Architecture and compliance reality: architecture.md
- Provider adapter ownership contract: adapters/README.md
- Event envelope schema: ../schemas/heavenzfire.event.v1/payment-event.schema.json

## Explicit non-goals

No stored-value balances, pooled customer funds, custodial wallets, peer-to-peer remittance, cross-border transfers, crypto custody/exchange, lending, payroll, cash-out, or autonomous payouts in this design. Each materially changes legal, banking, operational, and licensing analysis.

## Acceptance gates before any live integration

1. Zach approves legal entity, use case, customer/merchant role, funds flow, jurisdictions, provider and contracts.
2. Qualified counsel determines federal and state money-transmission/MSB status and any applicable exemptions or licenses.
3. Banking partner / processor underwriting accepts the actual business model and flow of funds.
4. PCI scope is documented with acquirer/provider and, where applicable, a QSA.
5. Privacy, consumer-protection, sanctions, fraud, dispute, refund, record-retention, incident-response and accessibility controls are approved.
6. Provider adapter is implemented and tested in provider sandbox only, then separately approved for production.
7. Muse independently verifies artifacts and evidence; Zach approves activation. No main-branch merge is authorized by this worker.
