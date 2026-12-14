# W5-13 — Sovereign Marketplace Design

**Status:** Design proposal; not an implementation or launch approval.  
**Owner:** W5-13 Marketplace  
**Repository:** `HeavenzFire/HeavenzFire`  
**Branch:** `worker/W5-13-sovereign-marketplace`

## Purpose

Define a federated, local-first marketplace for physical goods, services, and digital goods, with portable listings, privacy-preserving trust evidence, dispute workflows, and a compliance-aware settlement boundary.

## Non-negotiable constraints

- No advertising, behavioral tracking, sale of personal data, or pay-to-rank placement.
- No mandatory centralized identity provider; support local pseudonymous accounts and optional DID / verifiable-credential interoperability.
- No public global seller score. Reputation is contextual, explainable, evidence-backed, and portable by consent.
- No marketplace-operated custody, escrow, money movement, or transaction execution in this design.
- No hidden moderation or ranking decisions; provide reason codes and an appeal path.
- Local-first operation; federation is opt-in and must not silently export private data.
- Never treat an event log as proof that a payment actually settled. Settlement evidence must come from the authorized provider and be independently verifiable.

## Documents

- [Marketplace architecture](./marketplace-architecture.md)
- [Compliance and escrow boundaries](./compliance-boundaries.md)
- [Event ledger proposal](./heavenzfire.event.v1.schema.json)

## Lifecycle

1. Seller drafts a listing locally.
2. Policy validation checks required fields, category rules, prohibited goods, and jurisdiction constraints.
3. Seller explicitly publishes to selected discovery/federation scopes.
4. Buyer and seller communicate through privacy-preserving messaging.
5. The parties agree on terms and choose an eligible settlement method.
6. If a regulated escrow or payment service is needed, the parties are handed off to an appropriately authorized provider; the marketplace does not receive or control funds.
7. Delivery/acceptance and any dispute are represented as signed, append-only events.
8. Reputation attestations are issued only after a qualifying completed transaction and with clear consent.
9. Retention and export follow documented policy and applicable law.

## Proposed acceptance criteria (not yet tested)

- Listing schema supports versioning, expiry, provenance claims, jurisdiction, and moderation state.
- A listing can be created and searched locally without remote telemetry.
- Federation scopes are explicit and revocable for future synchronization.
- Reputation never collapses into one opaque universal score.
- Disputes preserve evidence integrity, access controls, deadlines, and appeal state.
- Ledger events are append-only, idempotent, causally linked, and signed by their issuer.
- Payment state is provider-sourced; marketplace events cannot independently mark funds as settled.
- Compliance checks can block or restrict a listing/transaction before publication or handoff.
- No payment, escrow, identity verification, or external provider integration is implemented by this design.

## Decision status

All content in this directory is a design proposal. Regulatory classification and launch readiness require jurisdiction-specific legal review, provider due diligence, security review, and explicit product approval. No transaction is authorized by this document.
