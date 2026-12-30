# Safeguarding pilot readiness and outcome tracking

**Status:** PRE-PRODUCTION — NO PILOT AUTHORIZED

## Gate 1 — Technical, privacy, security, and legal clearance

- [ ] All required exact-SHA technical workflows complete; no required job queued, failed, or unaccounted for.
- [ ] Deterministic consensus policy tests pass against the exact candidate SHA; policy version and evidence digest are retained.
- [ ] Native Core signed receipt collected and signature verified.
- [ ] Cascade wave jobs and aggregate proof complete.
- [ ] Freeze full regression, secret scan, runtime probe, signed receipt, and attestations complete.
- [ ] Live inference gap resolved with a configured, authorized runtime and measured evidence, if live inference remains in the product scope.
- [ ] Third-party rights, model/provider permissions, and license obligations cleared in writing; pending rights remain HOLD.
- [ ] Independent security and privacy review completed, with findings remediated or formally dispositioned.
- [ ] Legal review covers applicable Texas and federal privacy, child-safety, mandatory-reporting, record-retention, and evidence-handling obligations.
- [ ] No claim of production readiness based on simulation-only or zero-inference evidence.

## Gate 2 — Partner governance

- [ ] At least two qualified Texas safeguarding partners independently agree to participate.
- [ ] Written MOU/data-sharing terms approved by each partner's authorized legal and safeguarding leads.
- [ ] Roles, escalation ownership, mandatory-reporting boundaries, incident response, breach notification, records retention, deletion, and audit access are documented.
- [ ] Partner confirms the exact minimum data and lawful channel for any future handoff.
- [ ] No partner or participant is asked to send case details during exploratory outreach.

## Gate 3 — Controlled sandbox validation

- [ ] Synthetic fixtures only; no real names, contact details, narratives, media, or realistic case combinations.
- [ ] Deterministic consensus ACCEPT/ABSTAIN/DENY behavior, digest binding, duplicate verifier rejection, and fail-closed handling pass.
- [ ] Default-deny RBAC and cross-partner isolation tests pass.
- [ ] No consensus result can create an accusation, determine personal eligibility, make a statutory decision, or dispatch externally.
- [ ] Token expiry, replay prevention, revocation, and wrong-partner access denial tests pass if a separately approved token integration is later introduced.
- [ ] Audit events are tamper-evident; payloads and secrets are absent from logs.
- [ ] Incident response, rollback, access revocation, backup/restore, and deletion procedures are exercised.

## Outcome measures (only after Gates 1–3)

Report aggregate metrics only, with partner approval and suppression of small cells that could identify a person:

1. Median time from consensus-authorized internal handoff preparation to partner acknowledgement, if a future partner channel is separately approved.
2. Partner-confirmed completion rate, with denominator and exclusions defined in advance.
3. Unauthorized disclosure and privacy/security incident count and severity.
4. Consensus decision distribution (ACCEPT / ABSTAIN / DENY), with evidence-completeness and disagreement reasons.
5. Access-control denial and token-expiry/replay test results.
6. Independent safeguarding review findings and remediation closure.

Do not optimize for referral volume, automated detection, accusation rates, or speed at the expense of statutory duties or safety. Establish baseline definitions and reporting windows with partners before any pilot.

## Go / no-go

A pilot is **NO-GO** if any gate is incomplete, any required rights are pending, partner governance or lawful channel is unclear, real-person data would be collected before approval, or any reviewer identifies an unresolved unacceptable risk. Any future real-world operation requires its own documented legal and partner governance basis; a deterministic consensus ACCEPT is not a pilot approval. These documents do not themselves grant approval.
