# Draft minimal referral handoff contract and RBAC

**Status:** DRAFT / PRE-PRODUCTION ONLY  
**Schema version:** 0.1.0-draft

This contract is an interface-design proposal, not an authorization to collect, store, transmit, or process personal information. All test data must be synthetic. A boolean such as `contains_pii: false` is an assertion, not a detection or legal determination.

## 1. Example routing envelope

```json
{
  "schema_version": "0.1.0-draft",
  "referral_id": "ref_opaque_uuid",
  "status": "PENDING_HUMAN_REVIEW",
  "jurisdiction": "US-TX",
  "tier": "TIER_1_URGENT_REFERRAL",
  "source_release_sha": "d7b32722821d7b66be6d79c7ab44cfe6e7897c75",
  "target_partner_id": "partner_org_id",
  "handoff_token_ttl_seconds": 900,
  "contains_pii": false,
  "human_reviewer_signoff": {
    "required": true,
    "reviewed_by_role": "QUALIFIED_SAFEGUARDING_LEAD",
    "attested": false
  },
  "integrity": {
    "manifest_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "audit_log_required": true
  }
}
```

The example hash is a format placeholder, not a real digest. Do not treat this envelope as a complete referral record or include a narrative, identity, media, contact details, or case facts.

## 2. JSON Schema draft

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://example.invalid/heavenzfire/safeguarding/referral-envelope-0.1.0",
  "title": "HeavenzFire Minimal Referral Routing Envelope",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "schema_version",
    "referral_id",
    "status",
    "jurisdiction",
    "tier",
    "source_release_sha",
    "target_partner_id",
    "handoff_token_ttl_seconds",
    "contains_pii",
    "human_reviewer_signoff",
    "integrity"
  ],
  "properties": {
    "schema_version": { "const": "0.1.0-draft" },
    "referral_id": { "type": "string", "pattern": "^ref_[A-Za-z0-9_-]{8,80}$" },
    "status": { "const": "PENDING_HUMAN_REVIEW" },
    "jurisdiction": { "const": "US-TX" },
    "tier": { "enum": ["TIER_1_URGENT_REFERRAL", "TIER_2_PREVENTION_AGGREGATE"] },
    "source_release_sha": { "type": "string", "pattern": "^[a-f0-9]{40}$" },
    "target_partner_id": { "type": "string", "pattern": "^partner_[A-Za-z0-9_-]{3,80}$" },
    "handoff_token_ttl_seconds": { "type": "integer", "minimum": 60, "maximum": 900 },
    "contains_pii": { "const": false },
    "human_reviewer_signoff": {
      "type": "object",
      "additionalProperties": false,
      "required": ["required", "reviewed_by_role", "attested"],
      "properties": {
        "required": { "const": true },
        "reviewed_by_role": { "const": "QUALIFIED_SAFEGUARDING_LEAD" },
        "attested": { "const": false }
      }
    },
    "integrity": {
      "type": "object",
      "additionalProperties": false,
      "required": ["manifest_sha256", "audit_log_required"],
      "properties": {
        "manifest_sha256": { "type": "string", "pattern": "^[a-f0-9]{64}$" },
        "audit_log_required": { "const": true }
      }
    }
  }
}
```

The schema deliberately cannot attest that data is non-identifying. Production validation would require a separate, reviewed data-classification and enforcement design. The example is not suitable for dispatch: human signoff is false and no real partner or token is provisioned.

## 3. RBAC matrix

| Principal | Permitted | Prohibited |
|---|---|---|
| Unauthenticated user | View public information and emergency directions | Create or persist a referral; upload narrative, media, or identifiers |
| Triage / advocate reviewer | Access only approved routing metadata; record a qualified human review decision in a separately authorized system | Bulk export; alter audit history; investigate or attribute identity |
| Partner recipient | Accept or decline a single scoped, expiring handoff token after MOU and access approval | Enumerate other partners' referrals; broaden scope; retain data beyond approved terms |
| Security / compliance auditor | Read access-control, integrity, and release-gate evidence | Access survivor narratives or unrelated case records |
| AI / automation | No authority in referral decision or dispatch path | Accuse, identify, set referral status, attest human review, or dispatch externally |
| Platform administrator | Operate approved infrastructure under dual-control and audited break-glass procedures | Routine access to sensitive case content; edit or erase immutable audit records |

## 4. Mandatory enforcement requirements

- Default deny; tenant/partner isolation on every read and write.
- Short-lived, single-purpose tokens; enforce expiry server-side and prevent replay.
- Separate routing metadata from any future sensitive content. This draft defines no sensitive-content store.
- Log actor, purpose, object, action, timestamp, decision, and integrity metadata without logging payloads or secrets.
- Append-only or tamper-evident audit design; independent monitoring and tested restore.
- Human reviewer identity and qualification must be authenticated and independently authorized; never accept client-provided role strings as proof.
- Consent, mandatory-reporting, confidentiality limits, and legal basis require jurisdiction-specific counsel and partner approval. Consent does not override statutory duties.
- Tier 0 immediate life-safety situations bypass this platform and route to 911 or the applicable statutory emergency channel.
- No raw CSAM/CSEM or investigative media in general storage, logs, fixtures, or support systems.
- Do not deploy or use this draft to process real-person information.
