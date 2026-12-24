# Pediatric oncology scope options and 72-hour service blockers

**Repository:** HeavenzFire/HeavenzFire
**Branch:** pediatric/signed-verification-dual-approval-20261216
**PR:** #375 (draft, open, unmerged); parent PR #356 remains open/draft.
**Status:** design comparison only; service disabled; payment execution disabled.

## Texas-first vs national scope

| Dimension | Texas-first pilot | National program |
|---|---|---|
| Initial operating boundary | One state; Texas residence/provider eligibility can be defined in one initial policy | Multiple state residence/provider rules and cross-state cases |
| Governance and legal review | Texas entity, fundraising, privacy, healthcare-data, fiscal sponsor and payment review still required | Texas review plus state-by-state charitable solicitation, consumer/privacy, tax, healthcare, and payment analysis where applicable |
| Provider/family rails | Build and validate a small Texas provider/family-rail set | Many provider systems, local assistance programs, payment preferences and settlement conditions |
| Operational coverage | Smaller language, accessibility, time-zone, after-hours and escalation footprint | Broader staffing, language/accessibility and escalation coverage |
| Verification | One bounded set of approved issuers and eligibility rules can be piloted | More issuer types, differing documents, cross-state verification and more complex exceptions |
| Measurement | Easier to observe one cohort and test the 72-hour workflow end-to-end | Higher sample diversity but more confounding factors and more difficult attribution |
| Expansion risk | Lower initial complexity; does not eliminate legal or operational obligations | Higher compliance, service, data-flow and coordination burden |

**Operational conclusion:** Texas-first is the more bounded pilot design. It is not a legal exemption, not a launch decision, and not evidence of eligibility or payment readiness. National scope should remain disabled until the Texas workflow has been independently verified and state-by-state requirements, provider capacity, funding and service coverage are documented. Zach/governing authority must choose the scope; the example config remains `UNDECIDED`.

## 72-hour family-pay target

The service clock starts at request receipt:
- 0–4 hours: acknowledge and urgent human triage.
- By 24 hours: request missing minimum facts; offer caregiver attestation or navigator support.
- By 48 hours: human eligibility decision, reason code, amount, restrictions and appeal path.
- By 72 hours: only if approved, funded, verified and a family-selected payment rail is ready, initiate the instruction through a separately authorized provider. Settlement remains provider-dependent.

The 72-hour target is a service design, not a guarantee that money arrives within 72 hours. The current code does not initiate payment.

## Exact blockers before any real 72-hour payment workflow

1. **Legal and fiscal authority:** confirmed foundation/legal entity, board authority, tax status, authorized signers, fiscal sponsor if applicable, and counsel review.
2. **Scope decision:** Texas or national; approved residence/provider eligibility and expansion gates.
3. **Eligibility policy:** governing-approved diagnosis/treatment criteria, age boundary, award limits, donor restrictions, exceptions, appeal and independent reviewer rules.
4. **Funding:** verified available funds, restricted/unrestricted allocation, reserve and cash-flow policy. Do not approve an award against assumed or pledged funds.
5. **Identity and verification:** independent issuer/approver identity proofing, trusted public-key registry, vetted signature verification, key custody, revocation, trusted clock and dual-control separation.
6. **Durability and accounting:** replace process-local nonce registry and in-memory ledger with a durable transactional store; atomic intent + nonce commit; double-entry accounting; daily reconciliation; return/reversal handling; independent sampling.
7. **Payment operations:** selected and approved provider, family-selected rail, recipient validation, fees, failed transfer, return, settlement and reconciliation rules; no stored bank passwords or card credentials.
8. **Privacy and safety:** data-flow/PIA, minimum-data design, encrypted segregated identity vault, retention/deletion, access control/MFA, incident response, breach process and BAAs where required; HIPAA applicability determined by counsel for the actual operator/relationships/data flow.
9. **Service operations:** trained human reviewers, urgent triage coverage, language/accessibility, safe-channel preferences, after-hours escalation, case handoff and documented service-capacity limits.
10. **Independent acceptance:** synthetic end-to-end SLA tests, fault/timeout/replay/reconciliation tests, independent Muse review, and explicit Zach/governing approval.

## Current machine-enforced state

- `geography=UNDECIDED`
- `foundation_identity_confirmed=false`
- `service_enabled=false`
- `payment.execution_enabled=false`
- `external_contact_enabled=false`
- `public_communications_enabled=false`

No PHI collection, family/provider/foundation/bank contact, public communication, payment-provider integration, fund custody, money movement, or launch occurred.
