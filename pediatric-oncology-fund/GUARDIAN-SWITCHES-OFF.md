# Pediatric guardian switches — OFF posture

**Status: design and test fixture only. Not an active guardian service.**

All switches in `guardian-switches.example.json` are explicitly `false`:

- `guardian_service_enabled`
- `guardian_read_enabled`
- `guardian_contact_enabled`
- `payment_execution_enabled`
- `public_communications_enabled`

The existing pediatric program configuration and owner decision register independently keep service, payment execution, external contact, and public communications OFF. This guardian fixture does not override those controls.

## Fail-closed behavior

`guardian_gate.py` accepts only the exact schema and complete set of JSON boolean switches. Missing files, unreadable files, malformed JSON, unknown/missing fields, wrong types, or schema mismatch produce an invalid all-OFF state. No environment-variable override exists. Unknown actions are denied.

Every proposed action requires explicit guardian authorization and confirmed consent in addition to the relevant switches. The gate returns a deterministic decision code and does not log payloads, names, contact details, health information, or identifiers. A denied action never invokes its callback. The module has no network, storage, messaging, payment, identity-provider, or deployment adapter.

Consent and authorization are policy interfaces only. This implementation does not authenticate a guardian, establish legal authority, collect consent, contact anyone, or access child data. Tests use synthetic values only.

## Future enablement review — separate authorization required

No switch may be changed by this work. Any future proposal must be separately reviewed and explicitly authorized, with all of the following evidence before any switch change is considered:

1. Legal and privacy review for the precise jurisdiction, service scope, guardian authority, and child's rights.
2. A documented identity-proofing and guardian-authority model, including contested custody, revocation, expiration, and escalation.
3. A consent lifecycle with purpose limitation, plain-language notice, withdrawal, and auditable proof that does not expose sensitive payloads.
4. Independent security review, threat model, least-privilege permissions, retention/deletion policy, and incident response.
5. Separate review of each capability; contact, payment, and public communications must never be bundled into service activation.
6. Synthetic integration tests and independent verification of every entry point, including OFF defaults and failure modes.
7. A new explicit owner decision and release review. Silence, a passing test, or a merged code change is not authorization.

Until that separate process is completed, every committed switch remains OFF and no guardian or child-facing workflow is permitted.
