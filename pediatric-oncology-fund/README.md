# P1 — Pediatric Oncology Family Medical-Debt Relief

**Release posture: branch-only reference implementation; not launched.** Family-first assistance workflow and accounting/control design; not a lender, insurer, provider, payment processor, legal opinion, or active charity.

## Existing work consolidated
Builds on the repository's merged W5 audit (PR #327 and PR #331): one short request, minimum eligibility facts, no diagnosis dossier, human review for ambiguity, no automatic adverse decision, family choice of payment rail, dual-control approval, idempotency, append-only traceability, daily reconciliation, independent sampling, and small-cell suppression in aggregate reporting.

## 72-hour family-pay design
The clock starts when a request is received. It is a service target, not a guarantee of settlement:
- **0–4h:** acknowledge receipt and urgent human triage.
- **By 24h:** request only missing minimum facts; offer caregiver attestation or a navigator if provider paperwork is unavailable.
- **By 48h:** human eligibility decision, reason code, amount, restrictions, and appeal route.
- **By 72h:** if approved, funded, verified, and a family-selected rail is ready, initiate payment through a separately authorized provider. Settlement is provider-dependent. Never call an uninitiated instruction "paid."
If conditions are unmet, notify via the family's selected safe channel and escalate. Current code stops before payment-provider integration; execution remains disabled.

## Eligibility and access
- Geography config supports TEXAS, NATIONAL, UNDECIDED; example is UNDECIDED and blocks auto-approval pending Zach's decision.
- Foundation name and identity confirmation are separate; example remains unconfirmed. Do not infer identity from candidates in the audit.
- Age/diagnosis/treatment criteria require governing approval. Example age ceiling 21 is a configurable placeholder, not settled policy.
- No income test unless binding donor restrictions or governing instruments require it.
- Missing conventional documents, no bank account, unstable housing, shared address/device, language/disability barriers, and ambiguity never cause automatic denial; route to a human or accessible alternative.
- An engine rules match is not final approval; authorized human sign-off remains mandatory.

## Verification and anti-fraud
Verify only minimum eligibility facts with caregiver consent, using provider confirmation, caregiver attestation, or a separately protected document reference. Never collect full medical charts, SSNs, insurance credentials, bank passwords, or full card data in this application. Use pseudonymous case tokens; segregate identity/contact and evidence in an encrypted, access-controlled vault operated by an approved party. Prevent duplicate payments with idempotency keys; independently verify payee changes through a previously verified safe channel; require two-person authorization; record reversals rather than overwriting. Review concrete anomalies manually; no demographic proxies or opaque risk score. Appeals go to a different reviewer.

## Privacy / HIPAA-aware handling
HIPAA does not automatically apply to every nonprofit or assistance program; applicability depends on operator status and relationships/data flows. Before PHI collection: privacy-impact/data-flow assessment; counsel/privacy-officer determination; BAAs before vendor access where required; encryption in transit/at rest, least privilege, MFA, audit logs, retention/deletion schedule, incident response and breach-notification procedures. Prohibit PHI in GitHub, logs, analytics, email, and support tickets. Publish plain-language consent and purpose limitation; no sale, advertising, or data extraction. This reference package has no production identity vault, encryption service, BAA, HIPAA certification, or compliance attestation.

## Fund flow
Trace donor receipt → restricted allocation → family award approval → payment instruction → provider settlement → family receipt/return. Separate fees, hospital/intermediary pass-throughs, unspent balances, returns, and reversals. Production requires double-entry accounting and daily reconciliation. The in-memory hash chain is an integrity test primitive only, not accounting or settlement proof. No funds are held, solicited, transferred, or spent by this code.

## Launch blockers — Zach / governance
1. Foundation legal name, governing entity, board authority, tax status, authorized signers.
2. Texas-only or national scope; state-by-state registration/eligibility/payment review before expansion.
3. Published eligibility, award limits, donor restrictions, appeals, fiscal sponsor and banking.
4. Independent approvers, segregation of duties, reconciliation owner.
5. Counsel determination of HIPAA and state privacy obligations; retention, incident response, vendor BAAs.
6. Payment-provider due diligence, fees, family-safe delivery, settlement SLAs, return handling, explicit authorization.
7. Staffing, language/accessibility coverage, urgent after-hours triage.
8. Muse verification and Zach launch authorization.

Until closed: service disabled; scope undecided; foundation unconfirmed; payment execution, external contact, and public communications disabled.

## Tests
Run from this directory: `python -m unittest -v`. Tests cover scope config, human-review routing, missing verification, dual approval, disabled execution, idempotency/hash chain, and 72-hour clock math. They do not establish production security, legal compliance, settlement, or operational readiness.


## Signed evidence and scoped approval hardening (draft branch)

The follow-up branch replaces caller-supplied method labels and role-name counting with explicit signed-record contracts:

- A verification record binds a pseudonymous case token, method, issuer, evidence digest, issue/expiry times, nonce, and signature.
- Eligibility requires a trusted issuer-verifier callback; a bare `VerificationMethod` enum is a claim, not evidence.
- Verification is rejected when forged, expired, not-yet-valid, revoked, outside its case binding, or unverifiable.
- A dry-run payment intent requires exactly two distinct authenticated principal IDs and signatures bound to the same case, fund, amount, and destination digest.
- Approval records are rejected on signature failure, scope mismatch, expiry, duplicate/revoked nonce, or missing trusted verifier. A process-local atomic nonce registry rejects reuse across calls in the same process.
- Payment execution remains disabled. These records only gate a dry-run intent.

**Replay/durability boundary:** the included nonce registry is process-local and is lost on restart. It is a testable in-process guard, not durable replay protection. Production must replace it with a transactional nonce store committed atomically with the coordinator's intent ledger.

**Cryptographic boundary:** this module does not implement a production signature algorithm, identity provider, key registry, hardware key custody, revocation service, or trusted clock. The injected verifier must be backed by an independently governed public-key registry (for example, an Ed25519 verifier with protected key custody) before any real workflow. Unit-test signatures are deterministic fixtures, not production cryptography. Distinct principal IDs are meaningful only if the external verifier binds them to distinct people and rejects duplicate identities/accounts.

This remains a reference-only draft. It is not a legal determination, HIPAA attestation, production intake system, accounting ledger, or payment authorization service.


## Synthetic hardening slice (not production authorization)

A hardening module and adversarial tests now specify a file-backed SQLite WAL/FULL
ledger, append-only update/delete triggers, hash-chain verification CLI, fsync,
strict request allowlists, expanded PHI-pattern screening, HMAC-signed approver
envelopes, durable nonce consumption, expiry/revocation checks, and fail-closed
switch validation. The stdlib signing design uses a unique secret key per
approver; keys must be held outside this repository in an independently governed
secret store. HMAC is not public-key non-repudiation. SQLite durability and
locking depend on the deployed filesystem and require deployment-specific review.

The CI workflow is defined but has **not** been observed running on this commit.
Run the full suite with \`python -m unittest discover -s . -p "test_*.py" -v\`
from this directory. A sandbox test result is not a production deployment test.
See \`PRODUCTION-READINESS-GATES.md\` and \`INTEGRATION-PLAN-196.md\`.
