# HeavenzFire native payment software — merchant-owned core

**Status:** first-party accounting and transaction-ledger prototype. Not a bank, deposit account, card network, ACH operator, money transmitter, or settlement institution. No third-party checkout SDK or processor API is part of this core.

## Ownership boundary

HeavenzFire owns and can develop independently:

- Invoice creation, pricing, due dates, customer references and invoice state.
- Payment-intent records and a local append-only, SHA-256 hash-chained accounting journal.
- Operator-controlled settlement evidence references and explicit confirmation.
- Refund records, balances, receipts, reconciliation and audit exports.
- User interface, data model, storage format, business rules and future transport adapters.
- Provider-independent accounting calculations. No assumed percentage or fixed processor fee is embedded in the payment model.

The current supported payment evidence categories are bank statement, cleared check, processor dashboard evidence entered by an operator, and cash receipt. These are evidence labels, not network connections. The local journal stores no card numbers, CVV, bank credentials, routing/account numbers, passwords, or raw bank statements.

## First $79 customer workflow

1. Issue an invoice for the approved service and exact amount.
2. Provide payment instructions only through a secure, appropriate channel after the merchant has an approved receiving arrangement.
3. Record a payment intent. The invoice remains PAYMENT_PENDING.
4. Independently verify cleared funds in the merchant-controlled receiving account or verify a cleared check/cash receipt.
5. Record evidence type, minimal evidence reference, verifier, timestamp and explicit operator confirmation.
6. Only then transition the invoice to PAID; begin delivery only after written authority, scope and complete intake are confirmed.
7. Record a refund only after the refund itself has been independently executed and verified.

A customer screenshot, payment promise, webhook without authenticated origin, or local payment-intent record is not proof of settlement.

## State model

ISSUED → PAYMENT_PENDING → PAID → PARTIALLY_REFUNDED → REFUNDED

An unpaid invoice can be voided. The amount verified must match the invoice amount exactly. Refund totals cannot exceed settled funds.

## Native architecture roadmap

1. **Core accounting domain:** invoice, journal, payment intent, settlement evidence, refund, receipt and reconciliation invariants.
2. **Durable journal:** sequence validation, hash-chain validation, crash-safe append, exclusive writer lock, backup/restore and tamper-evident exports.
3. **Local operator console:** create invoices, inspect balances, reconcile deposits, record refunds and issue receipts. Offline-first; no telemetry.
4. **Transport boundary:** define a documented interface for customer-initiated bank transfers and any future approved rails. Keep it outside the accounting core; do not imply an adapter exists until implemented and tested.
5. **Settlement integration:** only pursue direct bank/network connectivity after written approval from the relevant financial institution and confirmation of legal, operational and security requirements.
6. **Production controls:** threat model, access control, key management, audit review, concurrency, disaster recovery, independent security review and end-to-end tests.

## Hard limits and honest claims

- Owning the software does not itself create a deposit account, payment network membership, ACH origination rights, card acquiring capability, or final settlement.
- The software must not fabricate settlement, mint monetary value, or mark an invoice paid based only on an untrusted message.
- This is a single-writer local library, not a production multi-user accounting system. Do not expose it as a public endpoint.
- A hash chain detects many later edits when replayed; it does not prove the underlying evidence is genuine, prevent deletion of the entire journal, or replace signed backups and access controls.
- Do not store bank credentials, card data, identity documents, tax IDs or raw statements in the ledger.
- This product is for HeavenzFire's own receivables. It is not a service for holding, transmitting or settling money for other people or businesses.
- No signup, spending, outreach, publishing, live payment, account modification or customer data collection is authorized by this code change.

## Tests

From services/business-reliability-service:

    node --test test/payment-ledger.test.cjs test/payment-lane.test.cjs
