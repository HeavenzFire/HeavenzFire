# Sovereign Marketplace — Architecture

## 1. System boundaries

The marketplace is a product and coordination layer, not a bank, escrow agent, payment processor, custodian, identity authority, or legal adjudicator.

Logical components:

- **Listing service:** schema validation, seller-controlled drafts, publication, revision history, expiry, withdrawal, category and attribute indexes.
- **Discovery:** local full-text and structured search; optional federated discovery with explicit scope controls.
- **Identity adapter:** local account keys first; optional DID and verifiable-credential adapters. Identity disclosure is selective and purpose-bound.
- **Trust service:** transaction attestations, credentials, seller-authored policies, and evidence provenance. No universal score.
- **Messaging:** end-to-end encrypted buyer/seller conversations; attachment scanning is local where feasible; report submission is explicit.
- **Policy engine:** category restrictions, prohibited-item rules, jurisdiction gating, sanctions/export-control escalation where applicable, and moderation reason codes.
- **Dispute workflow:** structured case states, evidence custody, mediation, appeal, and final outcome attestation.
- **Settlement adapter boundary:** redirect/API boundary to a duly authorized third-party provider. No funds held, pooled, routed, netted, or controlled by the marketplace.
- **Event ledger:** append-only event records for state transitions and audit, not a payment rail.

## 2. Listing model

Required listing fields:

| Field | Meaning |
|---|---|
| listing_id | Random, stable identifier; not derived from a person |
| schema_version | Versioned listing contract |
| seller_subject | Pairwise or local subject identifier |
| listing_type | physical_good, service, digital_good, community_offer |
| title / description | Seller-authored content |
| category | Controlled vocabulary plus extension namespace |
| terms | Price/quote, currency, availability, delivery and cancellation terms |
| condition | New/used/condition details where relevant |
| provenance | Optional claims with issuer, evidence reference, and confidence |
| jurisdiction | Seller-declared offer and delivery jurisdictions |
| visibility | private, local, selected federation, public |
| status | draft, review, published, paused, sold, expired, withdrawn, rejected |
| created_at / updated_at / expires_at | UTC timestamps |
| content_digest | Hash of canonical listing version |
| moderation | policy version, reason codes, appeal state; never a hidden quality score |

A revision creates a new immutable version and points to its predecessor. Withdrawal prevents future discovery but does not rewrite prior signed events. Personal data should be minimized in the public listing and stored separately under stricter access controls.

## 3. Discovery and federation

- Default index is local.
- Federation is opt-in per listing and per field group.
- A peer receives only the published projection, never the seller's private profile, message history, device identifiers, or local analytics.
- Support allowlists, blocklists, rate limits, signed peer metadata, abuse reports, and revocation.
- Search ranking is deterministic and explainable: textual relevance, explicit filters, freshness, and user-selected sort. No behavioral profiling, paid placement, or undisclosed reputation boost.
- Federation protocol must define tombstones, expiry, replay protection, conflict resolution, and data-minimizing replication.
- Peer discovery must not leak a user's searches or browsing history.

## 4. Trust and reputation

Do not compute a single public trust number. Represent trust as verifiable, scoped statements:

- completed transaction (issuer and counterparty signatures, where both consent);
- delivery/acceptance milestone;
- dispute opened/resolved/appealed, with outcome and authority;
- credential or qualification issued by a named issuer;
- seller policy and fulfillment history over a stated time window;
- moderation action with reason and appeal outcome.

Each attestation includes subject, issuer, scope, evidence digest/reference, issue time, expiry/revocation status, and disclosure policy. Claims must be distinguishable from verified facts. A party may dispute an attestation and attach a counter-statement. No negative review should expose private addresses, identity documents, or unrelated personal information.

Anti-abuse controls: Sybil resistance through rate limits and optional proof/credential requirements; collusion detection should use narrowly scoped, explainable signals and human review, not covert tracking. Do not sell reputation, allow paid removal of substantiated criticism, or reward review volume. Avoid permanent reputational penalties for unproven allegations.

## 5. Disputes and moderation

Suggested case states:

`opened → evidence_requested → evidence_submitted → mediation → resolved | escalated → appealed → closed`

- Preserve original evidence bytes and a digest; record who submitted it and when.
- Access is limited to parties and authorized reviewers.
- Provide deadlines, accessible reason codes, conflict-of-interest disclosure, and appeal.
- Distinguish platform policy enforcement from contractual disputes and provider payment disputes.
- The marketplace cannot reverse a provider settlement or declare a chargeback outcome.
- Emergency restrictions may hide a listing while preserving a reviewable reason and appeal path.
- Moderation actions are versioned and logged; private reporter identity is not disclosed to the accused by default.

## 6. Security and privacy

- Threat model: fake listings, counterfeit claims, stolen accounts, Sybil identities, review collusion, harassment, doxxing, malicious attachments, federation spam, replay, event tampering, insider abuse, and provider compromise.
- Use least privilege, key rotation, signed events, content-addressed evidence, encrypted private fields, and auditable administrative access.
- Separate public listing projections from private identity, payment-provider, and dispute data.
- No third-party analytics SDKs, ad pixels, cross-site identifiers, or background tracking.
- Local analytics, if later implemented, must be aggregate, opt-in where appropriate, and must not reconstruct individual behavior.
- Retention schedules must be purpose-bound and jurisdiction-aware. Legal holds are explicit and documented.
- Exports must support data portability without exporting other parties' private information.

## 7. Event-ledger integration

Use the proposed `heavenzfire.event.v1` envelope in `heavenzfire.event.v1.schema.json`. Marketplace-specific events are namespaced `marketplace.*`. Events are append-only and causally linked. A correction is a new compensating event; never silently mutate history.

Important: the ledger is not a source of truth for funds. Payment/escrow status must reference a signed provider event or verified provider receipt. An internal event such as `marketplace.settlement_observed` means only that the platform observed evidence; it is not itself settlement authorization.

## 8. Service interfaces (proposed, not implemented)

- `POST /marketplace/listings` — create a local draft.
- `PATCH /marketplace/listings/{id}` — create a new listing revision.
- `POST /marketplace/listings/{id}/publish` — publish to an explicit scope.
- `POST /marketplace/listings/{id}/withdraw` — stop future distribution.
- `GET /marketplace/search` — local/federated search with explicit scope.
- `POST /marketplace/attestations` — submit a signed, consented attestation.
- `POST /marketplace/disputes` — open a case.
- `POST /marketplace/disputes/{id}/evidence` — submit evidence.
- `POST /marketplace/settlement/handoff` — return provider choices/requirements; must not accept funds or credentials.

All write operations require authentication, authorization, idempotency keys, schema validation, and an audit event. These routes are design examples only; no server or API is implemented.

## 9. Open decisions

1. Initial permitted listing categories and prohibited-items policy.
2. Launch jurisdictions and seller/buyer eligibility.
3. Whether federation is enabled in the first release.
4. Credential issuers and verification policy.
5. Dispute reviewer model and independence requirements.
6. Approved payment/escrow providers per jurisdiction.
7. Retention periods and legal-hold procedure.
8. Whether digital goods require malware scanning, licensing metadata, or rights attestations.
