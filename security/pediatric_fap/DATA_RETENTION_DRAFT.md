# Data retention and minimization — draft

**Status:** design draft only. Synthetic data only in this repository increment. No production retention schedule is approved.

## Current invariant
- Do not collect or store real child, family, clinical, identity, financial-account, or payment data in this prototype.
- Do not add telemetry, advertising identifiers, behavioral profiling, data sale, or third-party analytics.
- Store the minimum synthetic fields required for a test; avoid copying source documents into fixtures.
- Do not implement automatic purge or destructive deletion until a reviewed retention schedule and authorization path exist.

## Required data inventory before any pilot
For every data class, record purpose, source, controller/processor role, sensitivity, storage location, authorized roles, sharing boundary, retention trigger, retention duration, legal-hold behavior, export format, correction path, and disposal method.

## Retention decision gates
1. Qualified counsel and records/privacy reviewers identify applicable legal, contractual, clinical, and sponsor obligations.
2. Define separate schedules for intake, consent, FAP evidence, clinical review metadata, eligibility decisions, audit records, incident evidence, and backups.
3. Distinguish active-case retention, appeal windows, audit retention, legal holds, and backup expiry.
4. Specify whether deletion is permitted, who authorizes it, how it propagates to replicas/backups, and how immutable audit evidence is preserved without retaining unnecessary personal content.
5. Test schedules with synthetic fixtures before production data is considered.

## Fail-closed behavior
Unknown purpose, owner, retention basis, legal hold, or disposal authority means do not ingest the data class or perform deletion. Preserve the uncertainty as a review item, not as an inferred permission.

## Acceptance evidence
A future implementation must include a data inventory, approved schedule, role matrix, legal-hold tests, export/correction tests, backup lifecycle tests, and independent review. This draft is not legal advice or approval.