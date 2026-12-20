# HeavenzFire payment ledger — first-party merchant workflow

**Status:** local prototype; not a bank, payment processor, ACH originator, card gateway, or settlement service.

## What HeavenzFire owns

- Invoice identifiers, line items, amounts, due/paid/refunded balances and status.
- Payment-intent records for bank transfer, check, cash, or an external hosted provider.
- Operator-entered settlement verification with evidence reference, verifier and timestamp.
- Receipts/reconciliation inputs, refund records and an append-only SHA-256 hash chain.
- Local file-backed persistence. The ledger contains no bank routing/account numbers, card numbers, security codes, passwords, or customer payment credentials.

## How a first $79 job can be paid

1. Operator issues invoice HF-YYYYMMDD-### for the approved Public Website Journey Review.
2. Customer pays by a bank-initiated transfer to the merchant's own business account, or by check. Payment instructions are supplied directly by the merchant through an appropriate secure channel; this repository stores no account details.
3. The ledger records PAYMENT_PENDING. A screenshot, email, customer assertion or payment-intent record is not settlement evidence.
4. Operator checks the actual bank account or cleared check, then records the evidence reference and confirms settlement.
5. Only then does status become PAID and the two-business-day delivery clock begin, subject to complete authorized intake.
6. Refunds are recorded only after the operator has independently completed and verified the refund through the bank/provider.

## State model

`ISSUED → PAYMENT_PENDING → PAID → PARTIALLY_REFUNDED → REFUNDED`

An unpaid invoice can be voided. An invoice cannot be marked paid without explicit operator confirmation, exact amount match and an evidence type/reference. Refund totals cannot exceed the amount recorded as paid.

## Important boundaries

- This is a merchant receivables ledger for HeavenzFire's own services. It does not accept or transmit money for other people or businesses.
- The `hosted_provider` method is a ledger label only. No Stripe, PayPal, bank or ACH API is connected.
- Bank transfer/ACH credits must be initiated and settled by the customer's bank and received by the merchant's bank. The software does not originate ACH entries.
- Do not expose this module as a public endpoint. It is currently a local single-writer library, not a multi-user production accounting system.
- A hash chain makes later edits detectable when the ledger is reloaded; it does not prove the underlying bank evidence is genuine, prevent deletion of the entire file, provide a digital signature, or replace backups and access controls.
- Do not store bank details, card data, tax IDs, identity documents or raw bank statements in the ledger. Keep only a minimal reference to evidence held in an access-controlled location.
- No customer work starts until cleared payment, written authority, exact scope and complete intake are verified. Human final QA remains required.

## Why not invent our own ACH/card rail?

ACH origination and card acquiring require access through regulated financial institutions and network participants. A software-only implementation cannot settle funds. The safe first-party boundary is to own the merchant-side workflow and use the customer's bank for push transfers; a hosted processor can be added later behind a narrow adapter if card checkout becomes worth its cost and terms.

## Test

From `services/business-reliability-service`:

```bash
node --test test/payment-ledger.test.cjs
```
