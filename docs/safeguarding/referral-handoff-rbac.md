# Draft minimal referral handoff contract and RBAC

**Status:** DRAFT / PRE-PRODUCTION ONLY
**Schema version:** 0.1.0-draft

This contract is an interface-design proposal, not an authorization to collect, store, transmit, or process personal information. All test data must be synthetic. A boolean such as `contains_pii: false` is an assertion, not a detection or legal determination.

## 1. Example routing envelope

```json
{
  "schema_version": "0.1.0-draft",
  "referral_id": "ref_opaque_uuid",
  "status": "PENDING_CONSENSUS",
  "jurisdiction": "US-TX",
  "tier": "TIER_1_URGENT_REFERRAL",
  "source_release_sha": "d7b32722821d7b66be6d79c7ab44cfe6e7897c75",
  "target_partner_id": "partner_org_id",
  "handoff_token_ttl_seconds": 900,
  "contains_pii": false,
  "consensus": {
    "policy": "safeguarding-consensus-v1",
    "decision": "ABSTAIN",
    "evidence_digest": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  },
  "integrity": {
    "manifest_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "audit_log_required": true
  }
}
```

Both example hashes are format placeholders, not real digests. Do not treat this envelope as a complete referral record or include a narrative, identity, media, contact details, or case facts. The example is non-dispatchable: ABSTAIN is not authorization, and no partner or token is provisioned.

## 2. Deterministic consensus authority

The consensus policy is the sole technical authority for the defined platform workflow transition. It is a deterministic function over a canonical, immutable evidence digest and a versioned policy:

- `DENY`: any reproduced counterexample, failed mandatory invariant, or failed mandatory gate.
- `ABSTAIN`: missing, malformed, stale, unrepeatable, or conflicting evidence; verifier disagreement; duplicate/non-independent verifier attestations; or incomplete quorum.
- `ACCEPT`: all mandatory gates explicitly pass and at least two structurally distinct verifier attestations accept the same evidence digest under the same policy version.

No human vote, role, title, model output, worker priority, or majority can convert DENY/ABSTAIN into ACCEPT or override the policy. The proposer cannot verify its own proposal. Distinct labels alone do not prove independence; production assurance requires trusted identity/key custody and externally enforced execution isolation. The policy evaluator does not itself fetch evidence, verify external signatures, establish legal authority, or prove source truth.

An ACCEPT may advance only the explicitly named internal platform state transition. It does not establish that a person committed wrongdoing, determine eligibility, make a statutory/mandatory-reporting decision, or authorize external communication, referral dispatch, investigation, or emergency response. The present draft defines no production dispatch capability. Immediate life-safety threats bypass this platform and go to 911 or the applicable statutory/emergency channel.

## 3. JSON Schema draft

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
    "consensus",
    "integrity"
  ],
  "properties": {
    "schema_version": { "const": "0.1.0-draft" },
    "referral_id": { "type": "string", "pattern": "^ref_[A-Za-z0-9_-]{8,80}$" },
    "status": { "const": "PENDING_CONSENSUS" },
    "jurisdiction": { "const": "US-TX" },
    "tier": { "enum": ["TIER_1_URGENT_REFERRAL", "TIER_2_PREVENTION_AGGREGATE"] },
    "source_release_sha": { "type": "string", "pattern": "^[a-f0-9]{40}$" },
    "target_partner_id": { "type": "string", "pattern": "^partner_[A-Za-z0-9_-]{3,80}$" },
    "handoff_token_ttl_seconds": { "type": "integer", "minimum": 60, "maximum": 900 },
    "contains_pii": { "const": false },
    "consensus": {
      "type": "object",
      "additionalProperties": false,
      "required": ["policy", "decision", "evidence_digest"],
      "properties": {
        "policy": { "const": "safeguarding-consensus-v1" },
        "decision": { "enum": ["ACCEPT", "ABSTAIN", "DENY"] },
        "evidence_digest": { "type": "string", "pattern": "^[a-f0-9]{64}$" }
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

The schema cannot attest that data is non-identifying or that consensus evidence is truthful. Production validation would require a separately reviewed data-classification and cryptographic-verification design. This example is not suitable for dispatch.

## 4. RBAC matrix

| Principal | Permitted | Prohibited |
|---|---|---|
| Unauthenticated user | View public information and emergency directions | Create or persist a referral; upload narrative, media, or identifiers |
| Consensus policy evaluator | Evaluate the canonical evidence digest and emit ACCEPT / ABSTAIN / DENY for the named internal state transition | Accuse, identify, determine eligibility, make statutory decisions, or dispatch externally |
| Evidence proposer | Submit a bounded proposal and evidence manifest | Self-certify or mutate authoritative state |
| Independent verifiers | Independently verify the same immutable evidence digest and attest a decision | Copy another verifier's conclusion; share execution/isolation identity; override mandatory gates |
| Partner recipient | No access in this pre-production draft | Receive or enumerate referrals; accept tokens; broaden scope |
| Security / compliance auditor | Read access-control, integrity, consensus, and release-gate evidence | Access survivor narratives or unrelated case records |
| Platform administrator | Operate approved infrastructure under least privilege and audited break-glass controls | Override consensus outcomes or edit/erase immutable audit records |

## 5. Mandatory enforcement requirements

- Default deny; tenant/partner isolation on every read and write.
- Consensus input must bind policy version, canonical evidence digest, immutable candidate revision, mandatory gates, verifier identities, execution IDs, and isolation IDs.
- Recompute the evidence digest; never trust a caller-supplied digest without canonicalization and verification.
- DENY and ABSTAIN are fail-closed and cannot be overridden by a human, model, coordinator, or majority vote.
- ACCEPT authorizes only the named internal platform transition; no external side effect is implied.
- Short-lived, single-purpose tokens; enforce expiry server-side and prevent replay if a future separately approved integration is designed.
- Separate routing metadata from any future sensitive content. This draft defines no sensitive-content store.
- Log actor, purpose, object, action, timestamp, policy version, decision, evidence digest, and integrity metadata without logging payloads or secrets.
- Append-only or tamper-evident audit design; independent monitoring and tested restore.
- Consent, mandatory-reporting, confidentiality limits, and legal basis require jurisdiction-specific counsel and partner governance. Consensus cannot waive statutory duties.
- Tier 0 immediate life-safety situations bypass this platform and route to 911 or the applicable statutory emergency channel.
- No raw CSAM/CSEM or investigative media in general storage, logs, fixtures, or support systems.
- Do not deploy or use this draft to process real-person information.
