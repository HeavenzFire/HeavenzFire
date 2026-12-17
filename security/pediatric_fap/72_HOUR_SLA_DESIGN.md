# 72-hour pediatric intake-to-decision SLA — DESIGN ONLY

Clock: elapsed UTC hours from a consented intake timestamp. This is an internal target, not a guarantee of hospital, sponsor, clinical, or government response times. External dependencies do not become approvals when delayed.

| Target | Stage | Owner role | Required evidence | Miss behavior |
|---:|---|---|---|---|
| 0–4h | Intake validation | Intake coordinator | Minimum necessary intake, guardian authority, consent, case nonce | ABSTAIN; escalate to operations lead |
| 4–12h | Clinical urgency review | Qualified clinical reviewer | Documented urgency triage; emergency care is never delayed for this workflow | ABSTAIN; escalate to clinical lead |
| 12–36h | Hospital FAP evidence | Hospital financial-assistance liaison | Application/status, determination, amounts, remaining appeal/next steps | ABSTAIN; escalate to FAP liaison lead |
| 36–60h | Sponsor eligibility review | Fiscal-sponsor diligence officer | Only after verified FAP exhaustion/final ineligibility; charitable eligibility evidence | ABSTAIN; escalate to sponsor compliance role |
| 60–72h | Independent decision verification | Independent reviewer | Provenance, hashes, FAP ordering, consent, conflict/replay checks | ABSTAIN; escalate to operations lead |

## Clock and escalation rules
- Each stage deadline is cumulative from intake; record start/completion timestamps and role identity in the decision provenance.
- At or after a missed deadline, the stage returns ABSTAIN and creates an escalation task. It never auto-advances to ALLOW.
- At 72 hours, any incomplete stage or missing independent review remains ABSTAIN. Notify the responsible internal role through the approved local workflow; no external contact is implied.
- A missed clinical review triggers clinical escalation, not financial substitution.
- A delayed/unknown FAP determination blocks all non-hospital funding consideration. Never infer FAP exhaustion from silence.
- Any stale, malformed, conflicting, unavailable, or unverified record resets the affected stage to ABSTAIN pending correction.
- A verified fraud/tampering or consent violation returns DENY for the affected action and records the reason.

## Ownership
Roles only; no named individuals are assigned. This design has not been staffed, clinically approved, or validated against a hospital/sponsor SLA.
