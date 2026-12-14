# Marketplace Event Catalog — Proposed

All names below are proposed event types under the `heavenzfire.event.v1` envelope. They are not evidence that any transaction occurred. Every payload needs a stricter event-specific schema before implementation.

## Listing aggregate

| Event | Required payload concepts |
|---|---|
| `marketplace.listing.created` | listing_id, seller_subject, listing_type, schema_version |
| `marketplace.listing.revised` | listing_id, revision, previous_digest, content_digest, changed_fields |
| `marketplace.listing.published` | listing_id, visibility_scope, policy_version, consent_reference |
| `marketplace.listing.paused` | listing_id, actor, reason_code |
| `marketplace.listing.withdrawn` | listing_id, actor, withdrawal_reason |
| `marketplace.listing.expired` | listing_id, expiry_time |
| `marketplace.listing.moderation_decided` | listing_id, decision, reason_codes, policy_version, appeal_deadline |

## Offer and fulfillment aggregate

| Event | Required payload concepts |
|---|---|
| `marketplace.offer.proposed` | offer_id, listing_id, buyer_subject, terms_digest, expiry |
| `marketplace.offer.accepted` | offer_id, seller_subject, accepted_terms_digest |
| `marketplace.offer.declined` | offer_id, actor, reason_code |
| `marketplace.fulfillment.updated` | offer_id, milestone, evidence_digest |
| `marketplace.delivery.confirmed` | offer_id, confirmer, evidence_digest |
| `marketplace.acceptance.recorded` | offer_id, accepting_party, terms_digest |

## Disputes and trust

| Event | Required payload concepts |
|---|---|
| `marketplace.dispute.opened` | dispute_id, offer_id, opener, reason_code |
| `marketplace.dispute.evidence_submitted` | dispute_id, submitter, evidence_digest, access_classification |
| `marketplace.dispute.mediated` | dispute_id, mediator_id, outcome_code |
| `marketplace.dispute.resolved` | dispute_id, outcome_code, decision_digest, appeal_deadline |
| `marketplace.dispute.appealed` | dispute_id, appellant, grounds_digest |
| `marketplace.trust.attestation_issued` | attestation_id, subject, issuer, scope, evidence_digest, expiry |
| `marketplace.trust.attestation_revoked` | attestation_id, issuer, reason_code |

## Provider handoff and observed status

| Event | Required payload concepts |
|---|---|
| `marketplace.settlement.handoff_requested` | offer_id, provider_id, jurisdiction, terms_digest, user_consent |
| `marketplace.settlement.provider_status_observed` | offer_id, provider_id, provider_reference, provider_state, receipt_digest, verification_method, observed_at |
| `marketplace.settlement.handoff_failed` | offer_id, provider_id, failure_code |

**Forbidden interpretation:** a marketplace event must never claim that the marketplace held, escrowed, released, refunded, or transferred money. Provider status is a separately sourced observation. The provider remains responsible for its own legally authorized financial operation.

## Event invariants

1. Each event has a unique event_id and idempotency key for its command boundary.
2. Aggregate sequence numbers are monotonic; concurrent writers must resolve conflicts without overwriting history.
3. Signatures cover a deterministic canonical representation and identify the issuer key.
4. Evidence is content-addressed; private evidence bytes are access-controlled and not embedded in public events.
5. Corrections use a new event referencing the superseded event; no silent edits or deletion of signed history.
6. Event time and observation time are distinct. Provider-supplied time is retained separately from platform observation time.
7. Event consumers validate schema version, signature, authorization, causality, replay window, and policy version.
8. Public/federated projections redact private subject identifiers and evidence references unless disclosure is explicitly authorized.
9. An event is an assertion by its issuer, not automatically a verified fact. Verification status and evidence provenance must be explicit.
10. A ledger projection must be rebuildable from accepted events and must expose gaps, invalid signatures, and conflicting sequence numbers.

## Example event

```json
{
  "event_id": "evt_01JMARKETPLACE000001",
  "event_type": "marketplace.listing.published",
  "schema_version": "heavenzfire.event.v1",
  "occurred_at": "2026-12-14T20:00:00Z",
  "issuer": {
    "subject_id": "seller:pairwise-subject",
    "key_id": "did:key:zExample#signing-key"
  },
  "subject": {
    "type": "listing",
    "id": "lst_01JMARKETPLACE000001"
  },
  "payload": {
    "listing_id": "lst_01JMARKETPLACE000001",
    "visibility_scope": "local",
    "policy_version": "marketplace-policy-draft-1",
    "consent_reference": "consent:publication:example"
  },
  "causality": {
    "aggregate_id": "listing:lst_01JMARKETPLACE000001",
    "sequence": 1,
    "parent_event_ids": [],
    "idempotency_key": "publish-lst_01JMARKETPLACE000001"
  },
  "privacy": {
    "classification": "private"
  },
  "integrity": {
    "canonicalization": "RFC8785-JCS",
    "digest_alg": "sha-256",
    "digest": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "signature_alg": "Ed25519",
    "signature": "EXAMPLE_ONLY_NOT_A_VALID_SIGNATURE"
  }
}
```

The example is illustrative only: the digest and signature are placeholders and must fail cryptographic verification. The schema's structural JSON parse does not prove schema conformance, cryptographic validity, or ledger interoperability.
