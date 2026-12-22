# Synthetic Safeguarding Policy Gate

A standard-library-only policy prototype for classifying draft and analysis requests across lives-support drafting, peaceful civilian-protection research, and public-spending transparency audits.

## Hard boundary

- Synthetic data only. Real personal, child, patient, family, case, location, biometric, or account data is rejected by field name.
- Weapons, weapon selection/design, targeting, surveillance, person tracking, covert collection, tactical intelligence, and autonomous coercion are explicitly denied.
- Intake and payment are hard-disabled and cannot be enabled by this prototype.
- Send, contact, publish, post, spend, disburse, deploy, enroll, and live-case adjudication are prohibited.
- ALLOW means only that a synthetic draft/analysis/test request passes this narrow classifier. It is not legal approval, deployment authorization, an emergency service, or permission to act on people.
- The module has no network, persistence, identity, payment, messaging, sensor, or external-action code.

## Ternary semantics

- +1 ALLOW: structured request is inside the synthetic, non-operational scope.
- 0 ABSTAIN: required scope information is missing or the action is unrecognized.
- -1 DENY: prohibited capability, identifying data, real data, or operational action is requested.

## Tests

Run from the repository root:

```bash
python -m unittest tests.test_safeguarding_audit_policy -v
```

Tests use synthetic request dictionaries only. They do not establish real-world effectiveness, deployment safety, legal compliance, or humanitarian outcomes.
