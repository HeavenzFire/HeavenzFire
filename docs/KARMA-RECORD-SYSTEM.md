# W3-3 — Karma Record System

**Repository:** `HeavenzFire/HeavenzFire`  
**Branch:** `feat/w3-3-karma-record-system-20261214`  
**Status:** Draft implementation for named independent technical verification and Zach approval. Not merged to `main`.

## Purpose and hard boundary

Karma is represented as a voluntary reflection and evidence record, not an oracle, diagnosis, moral authority, credit score, punishment engine, or claim that metaphysical causation has been measured. The implementation distinguishes:

- **Observable behavior:** an action, a declared intent source, reported/observed consequences, evidence quality, and any verifiable repair.
- **Metaphysical framing:** a user-authored belief or reflection. It is preserved as context only, has no scoring effect, and is never inferred by Sophia/Oasis.

No system score determines a person's worth, character, destiny, trustworthiness, access, employment, family status, or eligibility for services. No public leaderboard, cross-person ranking, automated accusation, or punitive action is supported.

## Canonical contracts

- Record: `heavenzfire.karma-record.v1` in `schemas/karma-record.schema.json`.
- Ledger event: `heavenzfire.event.v1`, event type `karma.recorded`.
- Projection: `heavenzfire.karma-projection.v1`.
- Runtime reference: `UnifiedField/Karma/karma-record.cjs`.

This work defines a domain payload and event adapter; it does **not** replace or fork the existing append-only ledger implementation. The existing FieldCore evidence ledger is a separate evidence store and does not itself establish a canonical shared event ledger. A production adapter must hand the normalized event to the designated single-writer `heavenzfire.event.v1` ledger owner; do not write a second ledger here.

### Event envelope

The event envelope contains `schema`, stable `eventId`, `eventType`, `occurredAt`, `recordedAt`, `source`, pseudonymous `subjectRef`, `payload`, and deterministic `projections.score`. The event ID is the record ID and is the idempotency key. Consumers must reject a duplicate ID with a different payload digest; identical re-delivery is an idempotent no-op. Preserve original event time and ingestion time separately.

## Field definitions

| Field | Exact meaning |
|---|---|
| action.category | Controlled descriptor: care, harm, repair, stewardship, deception, boundary, other. Describes reported action, not identity. |
| action.description | Brief factual description, max 500 chars; avoid sensitive narrative. |
| action.actorRef | Local pseudonymous actor reference. A legal name is not required. |
| action.occurredAt | ISO-8601 time of the action. |
| intent.declared | Voluntary statement of intended purpose; may be empty. |
| intent.source | self_report, direct_quote_with_consent, or unknown. Never infer intent from outcome. |
| intent.confidence | Confidence in the provenance of the declaration only. It is excluded from score. |
| consequences.outcome | benefit, harm, mixed, none_observed, unknown. Unknown is not equivalent to no harm. |
| consequences.impactMagnitude | Ordinal 0–4: 0 none/unknown; 1 minor; 2 moderate; 3 major; 4 severe. Must be justified by evidence. |
| consequences.confidence | 0–1 evidence confidence in the consequence assessment; not confidence in a person's moral character. |
| consequences.affectedPartyRefs | Optional local opaque references; collect only when necessary and consented. |
| balancing.status | not_applicable, open, offered, in_progress, completed, disputed. |
| balancing.repairMagnitude | Ordinal 0–4 estimate of repair magnitude; no credit until completed and verified. |
| balancing.verified | True only when the defined repair outcome is supported by independent or recipient-approved evidence. |
| evidence[] | Opaque local reference, evidence kind, optional SHA-256 digest, and capture time. Do not embed raw private content. |
| consent | Purpose, scope, status, retention, revocability, and optional receipt reference. |
| framing | Optional spiritual/metaphysical reflection, explicitly marked non-scoring. |

## Observable scoring model: `observable-impact.v1`

All calculations are deterministic and bounded. They describe recorded evidence only.

1. `grossImpact = impactMagnitude × consequenceConfidence`.
2. outcome `benefit`: `benefitUnits = grossImpact`; `harmUnits = 0`.
3. outcome `harm`: `harmUnits = grossImpact`; `benefitUnits = 0`.
4. outcome `mixed`: split gross impact equally between benefit and harm.
5. `none_observed` and `unknown`: zero numeric units, but preserve the outcome label and confidence; never rewrite unknown as no harm.
6. `verifiedRepairUnits = repairMagnitude × consequenceConfidence` only when status is completed **and** verified. Otherwise zero.
7. `unresolvedHarmUnits = max(0, harmUnits − verifiedRepairUnits)`.
8. `repairCoverage = min(1, verifiedRepairUnits ÷ harmUnits)`; null when harmUnits is zero.

Numbers are rounded to four decimal places. Repair coverage is capped at 100%; excess repair is not a transferable credit. No time decay, compounding, intent multiplier, identity modifier, demographic modifier, or metaphysical multiplier exists. There is no net karma score. Reports show benefit, harm, repair, and unresolved harm separately. A zero value means no supported numeric units in the selected records, not proof that no event occurred.

### Confidence rubric

- 1.00: independently corroborated outcome or direct artifact with clear provenance.
- 0.75: one direct observation or consented first-person statement with corroborating context.
- 0.50: single-source self-report or incomplete corroboration.
- 0.25: weak/incomplete evidence; use only for explicitly tentative reflection.
- 0.00: unknown, disputed without resolution, or no evidence supporting the consequence claim.

The runtime accepts a confidence value but does not adjudicate the rubric; the UI must display its evidence basis and allow correction/dispute. Intent confidence is provenance metadata only and never affects the outcome score.

## Consent, privacy, retention

- Local-first; no network export, telemetry, background collection, or third-party sharing by default.
- Private-self records may use `self_only`; records involving another person require explicit participant consent before storing their identifiable or attributable data.
- Denied or withdrawn consent blocks new writes. Revocation stops future processing and triggers the configured local deletion/retention workflow; immutable ledgers must use a privacy-preserving tombstone or cryptographic erasure design approved by the ledger owner, not pretend an append-only record can be physically erased.
- Store opaque local references and digests, not raw messages, recordings, medical data, location trails, or sensitive details.
- Retention is explicit, bounded (0–3650 days); zero means retain only in volatile session memory. Expiry must be enforced by the storage owner.
- Export requires preview plus explicit authorization. Shared reports must be aggregate-local and suppress small groups; no remote report endpoint is defined here.
- Children and other vulnerable people must not be profiled, ranked, or scored. No records about a child without a separately reviewed safeguarding and guardian/child-consent policy; default is deny.

## Anti-gaming and abuse controls

- No self-awarded repair credit: completed repair requires verifiable outcome evidence and a distinct verifier/recipient-approved source.
- Duplicate record IDs are idempotency keys; same ID with changed payload is a conflict, never an overwrite.
- Preserve source kind, timestamps, and digest; hash integrity is not proof that an observation is true.
- No score from action category alone, intent alone, metaphysical text, popularity, engagement, or repeated self-submission.
- Mixed and disputed outcomes remain visible; no silent averaging away contradictions.
- Rate-limit UI submissions locally; retain provenance for corrections as new linked records rather than editing historical events.
- Never infer missing facts. Affected-party consent and dispute path take precedence over an actor's preferred narrative.
- Sophia/Oasis must label self-report, observed, corroborated, disputed, and unknown separately.

## Sophia / Oasis projections

Sophia is a reflective assistant, not an adjudicator. It may summarize only records in the active consent scope, quote source references, identify missing evidence, and suggest voluntary repair steps. It must not diagnose, moralize, infer metaphysical truth, or recommend punishment.

Oasis may render:
- timeline of actions and consequence states;
- separate benefit/harm/verified-repair/unresolved-harm totals;
- confidence distribution and evidence provenance;
- repair status and open/disputed items;
- filters by user-selected date range and category;
- export preview and consent/retention controls.

Every chart/report includes scope, date window, record count, generation time, unknown/disputed count, and limitations. No cross-user comparison, public score, ranking, prediction, or automated consequential decision. No projection may be generated after consent withdrawal for the affected scope.

## Test and evidence protocol

Run from repository root:

```sh
node --test UnifiedField/Karma/karma-record.test.cjs
node --check UnifiedField/Karma/karma-record.cjs
node --check UnifiedField/Karma/karma-record.test.cjs
```

Tests cover event envelope mapping, exact arithmetic, intent/metaphysical invariance, mixed outcomes, repair verification/capping, consent denial/revocation, shared-scope consent, malformed inputs, and report limitations.

Evidence naming:
- `W3-3_KARMA_SCHEMA_<UTC timestamp>.json`
- `W3-3_KARMA_TESTS_<UTC timestamp>.txt`
- `W3-3_KARMA_REVIEW_<reviewer>_<UTC timestamp>.md`
- `W3-3_KARMA_INTEGRATION_<UTC timestamp>.md`

Do not fabricate test output or claim live ledger, Sophia, Oasis, or Windows runtime integration. This branch supplies a contract and pure projection core; persistence adapter, UI wiring, retention enforcement, cryptographic signatures, and end-to-end acceptance remain gated on integration verification.

## Review gates

1. A named independent technical reviewer: independently run tests, inspect schema, adversarially test consent/anti-gaming/privacy and verify event compatibility.
2. Zach: review scope, scoring ethics, child/vulnerable-person safeguards, and integration plan.
3. Merge: prohibited until explicit approval. This worker creates no merge and changes no `main` ref.
