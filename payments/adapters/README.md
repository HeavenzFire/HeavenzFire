# Provider Adapter Boundary — Zach-Owned

**Current state: disabled specification only.** No SDK, API client, credential loader, webhook listener, or transaction method is implemented here.

## Ownership

Zach alone approves provider choice, merchant account, legal entity, provider contract, pricing, credentials, production secrets, webhook configuration, settlement account, payout destination, risk controls, and production activation. GPT/Muse may review design and test fixtures but cannot assume account ownership or activate a provider.

## Adapter manifest (non-secret)

Each adapter must declare:

- provider_id, adapter_version, owner;
- supported payment methods, currencies and jurisdictions, verified against the signed provider agreement;
- environment state: disabled, sandbox, or production-approved;
- capability flags and explicit exclusions;
- provider idempotency behavior and retention window;
- webhook signature verification scheme identifier and replay policy;
- PCI/shared-responsibility matrix reference;
- data fields collected, purpose, retention and deletion behavior;
- settlement report format and reconciliation mapping;
- outage, timeout, duplicate, reversal, refund, dispute and unknown-status semantics;
- Zach approval reference and compliance review date.

Never store credentials, tokens, signing secrets, PAN, CVV, bank login data, or raw account/routing data in the manifest.

## Required adapter behavior before future implementation

1. Accept only policy-approved, scoped intents.
2. Enforce idempotency at the provider boundary and preserve the internal key.
3. Never infer success from a timeout or client-side redirect.
4. Verify provider callbacks cryptographically and reject stale/replayed/invalid events.
5. Fetch/verify authoritative provider status before ledger posting.
6. Emit normalized, provenance-rich events; retain provider event ID and raw-body digest, not unnecessary raw payload.
7. Model asynchronous states and partial failures explicitly.
8. Never alter settlement destination or payout details without out-of-band Zach approval and step-up verification.
9. Provide deterministic sandbox fixtures and contract tests before any production approval.

## Initial provider-neutral capability vocabulary

hosted_checkout, card_tokenization, ach_debit, ach_credit, bank_redirect, wallet_redirect, refund, dispute_events, settlement_reports.

Capability declaration is not permission to use it. Unsupported or unreviewed capabilities remain false.

## Fail-closed default

Every newly discovered or newly configured provider starts disabled. A configuration edit cannot elevate it to production-approved. Activation requires a separate Zach authorization record and review of legal, banking, PCI, security and operational prerequisites.
