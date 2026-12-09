# Family Compensation & Recovery Framework

## Purpose
Provide a traceable, privacy-preserving workflow for reviewing cases where assistance intended for a family was delayed, withheld, misdirected, or not released, and for recording any remedy an authorized decision-maker approves.

This is for independent ombuds offices, legal-aid partners, public-benefit administrators, hospital patient advocates, auditors, and other authorized reviewers. It is not a court, claims administrator, benefits eligibility engine, or source of legal entitlement.

## Core rule
A family should not be left to absorb preventable losses caused by an established administrative failure. The system must distinguish a reported concern from a verified finding, and a proposed remedy from a remedy actually paid.

## Minimal workflow
1. **Intake** — create a random case reference. Keep names, addresses, dates of birth, patient identifiers, and contact details in a separate access-controlled system. Never put protected health information or direct identifiers in this repository or public ledger.
2. **Eligibility and authority** — record the assistance program, governing policy or award, authorized amount, conditions, responsible releasing entity, and source documents supporting each field.
3. **Timeline** — record when funds were approved, due, requested, released, received, or denied. Preserve source references and who verified each event.
4. **Loss assessment** — record claimed loss categories and amounts separately from independently substantiated amounts. Avoid double-counting; distinguish direct loss, consequential loss, and non-monetary harm.
5. **Review** — an independent, authorized reviewer records findings, reasoning, conflicts, and an opportunity for the affected institution or agency to respond.
6. **Remedy decision** — record the decision-maker, authority, remedy basis, amount, payor, deadline, and appeal/reconsideration route. Software must not decide legal liability or calculate a legally owed award on its own.
7. **Payment verification** — record payment only when supported by reliable evidence. A promised, approved, or scheduled payment is not a completed payment.
8. **Closure and appeal** — close only after the remedy is fulfilled or a reasoned final disposition is recorded. Preserve appeal rights and correction history.

## Status vocabulary
reported → evidence_pending → under_review → finding_issued → remedy_proposed → remedy_authorized → payment_pending → paid_verified → closed

Alternative states: not_substantiated, referred, appeal_pending, withdrawn. Every status transition requires an actor, timestamp, and evidence or reason reference. Never skip directly from reported to paid_verified.

## Evidence and integrity
- Store evidence in an approved, access-controlled repository; this framework stores opaque evidence references and cryptographic digests only.
- Preserve original records and chain-of-custody metadata. A hash can show that a file has not changed; it does not prove authenticity or truth.
- Record source, collection time, collector, verification method, and limitations.
- Maintain append-only status and decision events. Corrections are new events that reference the superseded event; never silently overwrite history.

## Privacy and child safety
- Never publish child names, patient identifiers, medical records, addresses, school details, or identifying case narratives.
- Use a random case reference and keep the re-identification key outside this system with a designated data steward.
- Apply least-privilege access, encryption, retention limits, audit logging, and breach response.
- Public reporting must be aggregated and disclosure-reviewed; suppress small groups that could identify a family.
- Collect only information necessary to assess the claim.

## Accountability safeguards
- A reported delay is not automatically proof of misconduct, causation, or legal liability.
- Findings must identify the evidence standard and the reviewer’s authority.
- Give affected parties notice and a fair opportunity to respond, without exposing children or families to retaliation.
- Provide a documented appeal or correction path.
- Separate the reviewer from the entity whose conduct is under review.
- Do not rank hospitals, agencies, or individuals using unverified allegations.

## Metrics
Report only defined, auditable measures: time from approval to release and release to receipt; case counts and values by status; verified eligible amount, verified paid amount, and outstanding authorized amount; substantiated loss and remedy amounts separately; median and percentile processing times; appeal, reversal, and correction rates; and percentage of payments independently verified.

Do not call a proposed or authorized remedy compensation delivered. Do not claim recovered public funds or family benefit without source-backed records.

## Scope and limitations
This is a workflow and evidence model, not legal advice or a guarantee that compensation is available. Actual entitlement and remedies depend on the applicable program, contract, statute, facts, jurisdiction, limitation periods, and authorized decision-maker. Families should have access to qualified legal aid or an appropriate ombuds or advocacy office where needed.

Initial implementation is synthetic-data only. No real family case data should be entered until a qualified operator completes privacy, security, legal, and safeguarding review.

## Executable contract checks

Run the dependency-free semantic checks from this directory with Node.js 18 or newer:

```sh
node --test validate-case.test.cjs
```

`validate-case.cjs` enforces a narrow set of cross-field safeguards that the current JSON Schema does not express: a `paid_verified` status requires a positive verified payment, a verification timestamp and method, an evidence reference and SHA-256 digest, a matching payment-verification event, and a paid amount no greater than the authorized remedy amount. It also checks opaque identifier shape, event identifier uniqueness, status vocabulary, and selected text/reference bounds.

This is **not** a complete JSON Schema Draft 2020-12 validator, identity/PHI detector, evidence authenticity check, payment processor, or legal decision engine. The tests inspect selected schema constraints and exercise the semantic validator; they do not establish operational privacy or payment verification. Keep all fixtures synthetic.
