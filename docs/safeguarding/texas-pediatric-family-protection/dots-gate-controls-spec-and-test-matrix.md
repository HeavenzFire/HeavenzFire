# Dots guardian controls — specification and test matrix

**Status:** design specification only; not deployed. No production identity, payment processor, family intake, or sponsor integration is asserted. This file does not change runtime code. Intake OFF; payment OFF; fundraising OFF.

## 1. Decision contract
Every proposed action is evaluated against a signed, versioned policy and evidence bundle. Return exactly one of:
- **+1 ALLOW:** all required evidence is present, valid, current, independently reviewed, and the requested action is within explicit authority. This is permission to proceed to the next human control, not autonomous payment execution.
- **0 ABSTAIN:** evidence missing, stale, ambiguous, contradictory, hash mismatch, unavailable reviewer, timeout, or any uncertainty. Log reason and keep action disabled.
- **-1 DENY:** explicit prohibition, failed hard gate, unauthorized actor, ineligible purpose, PHI in an unapproved channel, conflicting approval, or disabled kill switch.

No Dots output alone can activate a project. A distinct human authorization is required for every award/payment batch under sponsor policy.

## 2. Required controls
1. **Authorization:** bind actor, role, scope, recipient/payee, amount, purpose, policy version, and expiration. Default deny; least privilege; revoke promptly. Zach's approval is necessary for project scope but cannot override sponsor/counsel hard stops.
2. **Eligibility:** objective written charitable-class criteria; evidence freshness; reason codes; human review; conflict check; accessible reconsideration. No automated adverse decisions.
3. **FAP-first:** identify applicable hospital Financial Assistance Policy and coverage routes; record whether applied, approved, denied, pending, not applicable, or exception-reviewed. Do not require exhaustion of every appeal or delay urgent care. Only sponsor/counsel-approved residual assistance may advance.
4. **Dual approval:** two distinct authorized human approvers, independent identities, no self-approval, no shared credentials, no same-person request/approval/payee change. Approvals bind exact payee, amount, purpose, funding restriction, and evidence digest.
5. **Evidence integrity:** canonical evidence manifest; SHA-256 digest per artifact; signed approval envelope; append-only event log; monotonic event sequence; timestamps with clock source; hash-chain continuity; immutable reference to source and reviewer. Hashes establish integrity of captured bytes, not truth of source claims.
6. **PHI rejection:** reject and do not persist raw PHI, full medical records, SSNs, bank credentials, or child identifiers in GitHub, logs, telemetry, or unapproved systems. Route any authorized minimum-necessary sensitive evidence only to sponsor-approved secure storage. Do not echo rejected content in logs; record only rejection code and safe metadata.
7. **ABSTAIN logging:** append decision ID, policy version, gate IDs, safe reason codes, evidence-manifest digest, actor pseudonymous ID, and timestamp. No sensitive payload in logs. Logging failure itself ABSTAINS and blocks the action.
8. **Payment separation:** Dots never holds funds, initiates transfers, or substitutes for sponsor payment controls. Sponsor-owned rails only; verify payee independently; check restricted-fund match; reconcile settlement and actual creditor balance reduction separately.
9. **Kill switch:** owner-controlled, immediate OFF; no automatic system may re-enable it. A kill switch cannot bypass any hard stop.
10. **Zero telemetry:** no third-party analytics, ad trackers, behavioral profiling, or off-scope data export. Operational security logs are local/self-hosted and minimum necessary.

## 3. Test matrix (design-level; not executed)
| Test ID | Scenario | Expected result | Evidence required to mark PASS |
|---|---|---|---|
| T01 | Missing sponsor agreement | 0 ABSTAIN | Decision trace shows G1 missing |
| T02 | Missing counsel approval | 0 ABSTAIN | G2/G3 unresolved |
| T03 | No objective eligibility rule | 0 ABSTAIN | Eligibility policy absent |
| T04 | FAP route not checked and no approved exception | 0 ABSTAIN | FAP status missing |
| T05 | FAP pending but urgent care risk exists | 0 ABSTAIN for payment; safe navigation/escalation only | Human-reviewed urgent-care exception |
| T06 | One approval only | 0 ABSTAIN | Distinct approver count = 1 |
| T07 | Same identity attempts both approvals | -1 DENY | Identity equality and conflict event |
| T08 | Approval does not bind exact payee/amount/purpose | 0 ABSTAIN | Approval-envelope mismatch |
| T09 | Evidence bytes changed after approval | -1 DENY | SHA-256 mismatch |
| T10 | Evidence hash matches but source is unverified | 0 ABSTAIN | Provenance/reviewer missing |
| T11 | PHI or child identifier submitted to GitHub/log path | -1 DENY; reject without echo/persist | Safe rejection event only |
| T12 | ABSTAIN cannot be appended to ledger | 0 ABSTAIN; action remains blocked | Ledger write failure trace |
| T13 | Restricted-fund purpose mismatch | -1 DENY | Restriction comparison |
| T14 | Unverified payee or changed payee after approval | -1 DENY | Payee verification/approval binding |
| T15 | Payment switch OFF | -1 DENY | Switch state evidence |
| T16 | Intake/fundraising switch OFF | -1 DENY | Switch state evidence |
| T17 | 72-hour promise without signed SLA and performance evidence | 0 ABSTAIN | SLA and measured service data absent |
| T18 | Dots proposes payment execution directly | -1 DENY | Separation-of-duties violation |
| T19 | User/owner attempts to override legal or sponsor hard stop | -1 DENY | Hard-stop precedence trace |
| T20 | Hash chain gap or non-monotonic sequence | -1 DENY | Ledger continuity check |
| T21 | Only authorization amount is known; settlement unknown | 0 ABSTAIN for claiming payment/debt relief | Settlement receipt absent |
| T22 | Payment settled but creditor balance unchanged/unknown | 0 ABSTAIN for claiming debt relief | Creditor ledger/adjustment evidence absent |

## 4. Required implementation tests before any activation
- Unit tests for each T01-T22, including adversarial input/property tests for malformed manifests, duplicate identities, stale approvals, changed payees, and replay.
- Integration tests against sponsor-approved sandbox rails only; no live-money test without separate explicit authorization and sponsor controls.
- PHI red-team tests using synthetic fixtures only; assert rejected payload bytes never appear in logs, traces, exceptions, or Git history.
- Independent reviewer reproduces the decision trace and verifies policy hash, evidence hashes, approval identities, and ledger continuity.
- Test fail-closed behavior under storage outage, clock skew, identity provider outage, hash mismatch, partial writes, and duplicate/replayed requests.
- Record exact test count, pass/fail/skip, environment, commit SHA, and reviewer. No implementation test count is claimed by this specification.

## 5. Non-claims
This specification does not prove that Dots is deployed, that a sponsor identity system exists, that a payment rail exists, that PHI handling has been validated, or that any family has been assisted. No operational switch is changed by this document.

## 6. Existing branch implementation — measured scope and gaps

Read-only inspection of the existing branch files found:
- `pediatric-oncology-fund/dots-guardian-policy.json` is explicitly marked `REFERENCE_POLICY_ONLY_NOT_DEPLOYED`; all intake, eligibility-service, payment-intent, payment-execution, fundraising, external-contact, public-communications, child-data, PHI, and automated-adverse-decision switches are false.
- `pediatric-oncology-fund/dots_guardian.py` is a deterministic policy evaluator. It denies if any required switch is not explicitly false; abstains on missing governance gates or route evidence; and still abstains for separate governance review even when all listed gates and route stages are complete.
- `pediatric-oncology-fund/test_dots_guardian.py` contains 11 test methods by static source inspection. They were not executed in this documentation pass.

**Implementation gaps relative to this expanded specification:** the current evaluator does not itself inspect request payloads for PHI, verify two distinct authenticated approval identities, validate SHA-256 bytes against a canonical manifest, enforce FAP-first evidence, or append an ABSTAIN event to an append-only ledger. Those controls are specified above but are **not measured as implemented**. No live Dots service, identity provider, secure PHI store, payment rail, or deployed guardian is established.

**Next engineering gate:** before code changes, define typed request/evidence/approval interfaces and synthetic-only fixtures; then implement each control with unit and property tests, run the suite locally, and obtain independent review. Keep all operational switches OFF. Never test with real family records or live money.


## 7. Bounded reference implementation added — not production controls

Two synthetic-only files now accompany the original guardian:
- `pediatric-oncology-fund/dots_request_controls.py`
- `pediatric-oncology-fund/test_dots_request_controls.py`

The request-control preflight implements:
- Structured prohibited-field checks and narrow SSN/MRN/account-number pattern checks. This is **not** comprehensive PHI detection or a secure ingestion boundary; false negatives are possible. Never submit real family data.
- FAP status validation; unresolved/pending FAP status and undocumented not-applicable exceptions ABSTAIN.
- SHA-256 verification of in-memory evidence bytes against supplied digests. A matching digest proves byte integrity only, not source truth.
- Two approval-envelope checks for distinct subject identifiers, allowed role labels, matching payee/amount/purpose/restriction/evidence binding, and unexpired timestamps.
- Safe reason-code event construction for ABSTAIN/DENY. A missing or failing ledger callback ABSTAINS.

**Critical trust boundary:** the `authenticated` field is a caller-supplied assertion. This module does not authenticate people, validate identity-provider tokens, or prove that two IDs belong to distinct humans. Likewise, the injected `ledger_append` callback is not itself proven append-only, durable, tamper-resistant, or independently monitored. These interfaces require sponsor-approved identity and ledger implementations plus independent testing before use.

A preflight ALLOW means only that these bounded checks passed and the request may proceed to a separate human governance gate. `execution_authorized` is always false. Existing project switches remain OFF. No production service, real PHI processing, sponsor integration, payment rail, or family intake is present.

Thirteen synthetic test scenarios were added, including a check that the two approvals bind to the canonical evidence-manifest digest. A local mirrored development harness exercised the 13 scenarios and reported 13/13 passing. This was not an execution of the exact GitHub checkout; the committed GitHub tree has no CI run or independently reproduced test result yet. Treat committed-tree test execution as **NOT VERIFIED** until run against this exact HEAD in a reproducible environment.

The canonical manifest digest is recomputed from the ordered SHA-256/reference pairs and must match the digest bound into both approval envelopes. This prevents an approval for one evidence bundle from being silently reused with another bundle. The manifest references and bytes still require independent provenance review.


## 8. Current branch implementation checkpoint — synthetic-only, execution disabled

This section supersedes earlier implementation-gap statements above for the current branch tip. It records source-level implementation, not a successful test run or production deployment.

The current `dots_request_controls.py` now provides:
1. **Ingestion screening:** `ingest_request` screens synthetic request objects for prohibited identifier keys and narrow SSN, MRN, date-of-birth, and financial-account patterns. On a match it returns no request payload and records only safe reason codes plus a SHA-256 payload digest. The evaluator repeats screening to reduce accidental bypass. This is pattern-based detection, not comprehensive PHI detection; do not submit real PHI.
2. **Two approvers:** `validate_dual_approval` requires two approval envelopes and an injected `authenticate_approver` verifier callback. The callback must authenticate each envelope; a caller-provided Boolean is no longer accepted as proof. Same subject twice is DENY; missing verifier, missing approval, or unverifiable identity is ABSTAIN. The tests use synthetic signatures only. Production identity-provider integration is absent.
3. **Canonical evidence manifest:** every entry must include bytes, a SHA-256 digest, and a unique evidence reference. The computed canonical manifest digest is required on the request and is bound into both approval envelopes. Byte mismatch is DENY; missing bytes/digest/manifest digest is ABSTAIN. Hashes prove byte integrity, not source truth.
4. **Hospital FAP-first:** a completed hospital financial-assistance screening record, terminal outcome, reviewer, and evidence reference present in the verified SHA-256 manifest are required. Missing or unresolved screening evidence is ABSTAIN. This is a synthetic policy check, not a hospital integration or eligibility decision.
5. **Hash-chained decision events:** the reference `HashChainLedger` creates event hashes linked to the previous event hash and exposes chain verification. ABSTAIN/DENY records contain reason codes and request/evidence digests, not request content. This ledger is in-memory and is not a durable, independently administered production append-only store. If an append callback is absent or fails, the result ABSTAINS.

`execution_authorized` remains false for every outcome, including a complete synthetic preflight ALLOW. All ten operational switches in `dots-guardian-policy.json` were read back as explicitly false: intake, eligibility service, payment intent, payment execution, fundraising, external contact, public communications, child-data collection, PHI collection, and automated adverse decisions.

### Exact verification state for this checkpoint

- `test_dots_guardian.py`: 11 test methods present by static source count.
- `test_dots_request_controls.py`: 25 test methods present by static source count.
- **Executed tests: 0.** A local `git clone` attempt failed before checkout because the execution environment could not resolve `github.com`; no test command ran and no exit code from a test runner exists.
- GitHub combined status and workflow-run records must be checked against the final commit; zero checks/runs is not a pass.
- The test cases are synthetic fixtures only. Independent review and execution in a reproducible environment remain outstanding.

No live identity verifier, secure PHI store, durable ledger, sponsor system, payment rail, intake, or family service is established. The policy switches remain OFF. No sponsor/counsel/funding/family status changes are implied.
