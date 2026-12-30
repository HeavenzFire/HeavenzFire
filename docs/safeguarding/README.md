# HeavenzFire Safeguarding Initiative — Texas starter package

**Status:** PRE-PRODUCTION / DOCUMENTATION DRAFT
**Reference release candidate:** `d7b32722821d7b66be6d79c7ab44cfe6e7897c75`
**Release posture:** PARTIAL SIGNOFF — NOT RELEASE APPROVED

This package is a planning and review artifact only. It does not authorize production deployment, collection of personal information, referral dispatch, partner outreach, or a safeguarding pilot. No real-person, survivor, child, incident, or investigative data may be entered into development or test systems.

## Contents

- [Runner debug and release-gate runbook](runner-release-gate-runbook.md)
- [Texas partner outreach email template](texas-partner-outreach-template.md)
- [Draft referral handoff contract and RBAC](referral-handoff-rbac.md)
- [Pilot readiness and outcome tracking](pilot-readiness.md)

## Authority model — deterministic consensus

**Deterministic consensus is the platform's technical authority for machine-verifiable workflow decisions. It is not a human authority and does not derive its decision from a person's discretion, title, vote, or override.** The consensus policy evaluates the same immutable evidence digest using fixed, versioned rules. A reproduced counterexample or failed mandatory invariant/gate yields DENY; missing, malformed, stale, or conflicting evidence yields ABSTAIN; ACCEPT is possible only when every mandatory gate passes and the required independent verifier attestations agree on that digest.

An ACCEPT may authorize only the narrowly defined, deterministic platform state transition covered by the policy. It is not a finding about a person, a determination of truth or eligibility, a mandatory-reporting decision, legal advice, or authorization to contact, identify, accuse, investigate, or dispatch to an external party. No model, worker, operator, or majority vote may bypass DENY or ABSTAIN. The implementation is a policy evaluator, not a live referral or dispatch integration.

This machine-authority boundary does not erase legal duties or grant the platform powers it does not possess. Any real-world safeguarding judgment, statutory report, emergency response, partner agreement, or handling of personal information remains governed by applicable law and the responsible qualified people and organizations. Immediate danger bypasses this platform and goes to 911 or the appropriate statutory/emergency channel.

## Non-negotiable safeguards

1. Immediate life-safety threats bypass this platform and go to 911 or the appropriate statutory/emergency channel.
2. The platform is not an investigative, surveillance, attribution, reporting, or emergency-response service.
3. AI and automation cannot accuse, identify, investigate, determine a person's eligibility, or dispatch externally. Deterministic consensus may authorize only an explicitly specified platform state transition.
4. No CSAM/CSEM, raw investigative media, survivor narrative, or direct identifiers in general application storage, logs, fixtures, or issue trackers.
5. Use synthetic fixtures only until all technical, legal, privacy, security, partner, and governance prerequisites are documented.
6. Never represent queued, in-progress, missing, or unverified evidence as passed.
7. Consensus ACCEPT is not evidence of human, legal, partner, or statutory authorization; consensus DENY/ABSTAIN cannot be overridden by a person or model.

## Review requirement

These drafts require review by qualified Texas safeguarding partners, privacy/security professionals, and legal counsel familiar with applicable Texas and federal obligations. They are not legal advice and do not establish a lawful basis for processing or sharing data.
