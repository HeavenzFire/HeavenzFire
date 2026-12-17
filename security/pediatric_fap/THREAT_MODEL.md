# Pediatric lane threat model

## Assets
Child safety and dignity; guardian authority and consent; minimum-necessary family/health/financial evidence; hospital FAP determinations; charitable eligibility; restricted funds; decision ledger; sponsor diligence records.

## Trust boundaries
Family intake; guardian-provided evidence; hospital FAP systems; clinical review; fiscal sponsor; internal coordinator; ledger/checkpoint; any future funding or payment adapter. All external evidence is untrusted until independently verified.

## Adversary and failure capabilities
Malformed, stale, forged, replayed, conflicting, or selectively omitted evidence; duplicate submissions; unauthorized guardian or staff action; insider privilege misuse; timing races; ledger alteration/rollback; dependency outage; clock skew; accidental payment-path activation.

## Required invariants
- FAP precedes every non-hospital funding source; unknown FAP status abstains.
- Consent, clinical urgency, eligibility, provenance, freshness, and conflict checks are mandatory.
- Only exact +1 may authorize a nonpayment-support review; 0 never advances authority; -1 blocks the affected action.
- Payment remains disabled regardless of decision outcome.
- Hash chain, nonce/sequence replay checks, and independent recomputation apply to every recorded decision.
- No child/family data is sent to telemetry or third-party services by default.

## Out of scope / assumptions
No clinical diagnosis, legal/tax determination, eligibility adjudication for any real child, sponsor selection, hospital integration, production identity, production independent checkpoint, or payment/disbursement is implemented. Test fixtures contain no real personal or medical information.
