# Life-First Resource Accountability — v1

**Attribution:** Zachary Dakota Hulse a.k.a. HeavenzFire  
**Repository:** HeavenzFire/HeavenzFire  
**Implementation:** `resource_ledger.py` and `test_resource_ledger.py`  
**Status:** Synthetic-data reference model; branch-only; not launched.

## Purpose

Record the lifecycle of restricted resources in a way that makes the difference between funds received, resources allocated, payment instructions, settlement records, and recorded family receipt explicit.

This is a small reference model, not a production accounting system. It has no network, database, identity provider, payment adapter, patient intake, or external side effects.

## Supported event lifecycle

1. `FUND_RESTRICTION_RECORDED` — establishes one immutable purpose and currency for a fund.
2. `FUND_RECEIVED` — records a synthetic receipt after the restriction exists.
3. `ALLOCATION_APPROVED` — reserves available restricted balance for one pseudonymous case and allocation.
4. `ALLOCATION_RELEASED` — releases an approved allocation before payment intent creation.
5. `PAYMENT_INTENT_CREATED` — records an intent; it does not initiate a payment.
6. `PAYMENT_INITIATED` — records a claimed initiation; it does not prove settlement.
7. `SETTLEMENT_CONFIRMED` — records a claimed settlement; it does not prove family receipt.
8. `FAMILY_RECEIPT_CONFIRMED` — records a receipt assertion; it is not independently verified by this module.

Each event has a schema version, pseudonymous actor token, event ID, UTC timestamp, fund, currency, purpose, optional integer minor-unit amount, optional pseudonymous case/allocation tokens, idempotency key, optional opaque evidence digest reference, previous-event digest, and its own digest.

## Enforced invariants

- A fund's purpose and currency are recorded once and cannot be silently changed.
- No receipt or allocation can precede the fund restriction.
- Allocations cannot exceed available restricted balance.
- Allocation lifecycle events must retain the exact fund, case token, allocation token, amount, purpose, and currency.
- Lifecycle transitions cannot be skipped or replayed.
- A released allocation restores available balance and cannot later proceed to payment.
- Idempotency keys are unique.
- Event timestamps are non-decreasing and timezone-aware.
- The hash chain is checked before every append and during verification.
- Invalid appends do not mutate the ledger.

## Reconciliation

The reference projection reports received balance, available balance, net allocated amount, released amount, and the amount currently at each lifecycle stage. A discrepancy is an error to investigate; the code does not force totals to match.

All amounts use integer minor currency units. No floating-point currency arithmetic is used.

## Privacy and security boundaries

- Case and actor references must be pseudonymous tokens.
- Evidence references are SHA-256 identifiers, not document paths or document contents.
- Do not place names, contact details, diagnoses, medical records, account numbers, credentials, or other personal data in this ledger.
- The hash chain is tamper-evident within this in-memory test model; it is not a signature, trusted timestamp, durable audit store, or protection against a privileged operator rewriting the entire history.
- The module does not authenticate actors or establish that an actor is authorized. Actor tokens are structural identifiers only.
- The module does not independently validate a fund receipt, payment initiation, settlement, or family receipt against a bank, provider, or family member.

## Deliberately not implemented

Durable storage, transactional concurrency, double-entry accounting, reversal/return workflows, trusted signer/key infrastructure, identity and consent services, external verification, privacy vault, legal/compliance determinations, payment-provider integration, and operational service-level measurement remain out of scope.

Payment execution, real family intake, external contact, and production deployment remain disabled.

## Tests

Run from this directory:

```sh
python -m unittest -v
```

The tests exercise synthetic lifecycle completion, reconciliation, restriction enforcement, balance limits, transition ordering, scope binding, release behavior, idempotency, timestamp ordering, pseudonymous token validation, opaque evidence references, and tamper detection.

Passing tests demonstrate only the behavior of this reference implementation. They do not establish production readiness, legal compliance, accounting assurance, or that families have received funds.
