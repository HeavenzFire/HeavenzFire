# Dots production-readiness gates — evidence register

**State at commit:** NOT PRODUCTION READY. This table is deliberately conservative.
PASS requires independent, reproducible evidence on the exact candidate commit.
A single ABSTAIN means the system is not production-ready. No gate is promoted by
documentation, code presence, a sandbox-only test, or an author assertion.

Status vocabulary: PASS = independently verified; FAIL = a demonstrated defect;
ABSTAIN = evidence absent, incomplete, stale, or not independently verified.

## A — software gates

| Gate | Required evidence | Status | Evidence / current blocker |
|---|---|---:|---|
| A1 Durable append-only ledger | fsync-backed durable append, hash-chain verification, tamper CLI nonzero, restart recovery, no PHI | ABSTAIN | `dots_hardening.py`, `test_dots_hardening.py`; CI predecessor run 51714782562 passed 93 discovered tests, but independent Muse rerun, deployment filesystem review, and runtime integration remain absent |
| A2 Signed approver authentication | distinct per-person keys, signature verification, expiry, nonce replay, revocation, identity collision denial | ABSTAIN | HMAC design/tests in `dots_hardening.py`; external key registry/custody, governed revocation source, and production evaluator integration absent |
| A3 PHI boundary | strict allowlist, expanded patterns, adversarial synthetic corpus, hash-only audit | ABSTAIN | `validate_request_schema`, `contains_phi`, synthetic tests; predecessor CI run 51714782562 passed 93 discovered tests; broader false-positive/false-negative validation and privacy review absent |
| A4 Evidence provenance | source authenticity, issuer verification, source hashes, correction lineage | ABSTAIN | Existing manifest hash checks are not source-authenticity proof; issuer controls absent |
| A5 Authorization and settlement | authorization-to-disbursement-to-receipt-to-settlement reconciliation | ABSTAIN | No provider, bank, sponsor, or family settlement integration; no settlement evidence |
| A6 Fail-closed configuration | schema validation, unknown/missing switches fail closed, signed change record required for ON | ABSTAIN | `validate_fail_closed_config` tests; no governed signed-change verifier/key service or integration with deployed policy evaluation |
| A7 Adversarial resilience | replay, tamper, race, malformed/oversized, expiry, ledger-failure tests | ABSTAIN | `test_dots_hardening.py`; predecessor CI run 51714782562 passed 93 discovered tests; Muse rerun on the final candidate remains absent |
| A8 Access control and key custody | least privilege, MFA, hardware-backed custody, rotation, revocation, recovery drills | ABSTAIN | No deployed identity/key infrastructure or independent security assessment |
| A9 Privacy and data lifecycle | data-flow review, retention/deletion, incident response, vendor/BAA determination | ABSTAIN | No approved operator, vault, counsel/privacy review, or operational evidence |
| A10 Accounting and reconciliation | double-entry books, segregation, daily reconciliation, returns/reversals | ABSTAIN | No sponsor-controlled accounting/bank controls or live reconciliations |
| A11 Build/release integrity | reproducible CI, dependency controls, signed artifacts, protected branch and release attestations | ABSTAIN | Workflow run 51714782562 passed 93 discovered tests on predecessor SHA bbb...; final doc-only candidate run and dependency controls, signed artifacts, branch protection, and release attestations remain pending/absent |
| A12 Independent release authorization | independent security review, governance approval, exact-scope owner authorization | ABSTAIN | No independent signoff or release authorization |

## B — program and governance gates

| Gate | Required evidence | Status | Evidence / current blocker |
|---|---|---:|---|
| B1 Legal entity and authority | formation, governing authority, tax status, authorized signers | ABSTAIN | Decision register says unformed/unconfirmed |
| B2 Fiscal sponsor | selected sponsor, completed diligence, signed agreement | ABSTAIN | None selected; none contacted |
| B3 Counsel and regulatory review | Texas counsel signoff; charity, privacy, HIPAA, payment analysis | ABSTAIN | No counsel retained/reviewed |
| B4 Funding and restrictions | committed/received funds, donor restrictions, approved budget | ABSTAIN | $0 received / committed / spent; $250 not authorized |
| B5 Eligibility and appeals | approved charitable class, published criteria, human review and appeal process | ABSTAIN | Governing policy unresolved |
| B6 Safeguarding and operations | staffing, child safeguarding, accessibility, language, urgent coverage | ABSTAIN | No operational program or approved procedures |
| B7 Independent financial controls | sponsor account, dual controls, reconciliation, audit | ABSTAIN | No sponsor/accounting controls exist |
| B8 Owner/governance authorization | exact scope, independent review, explicit release decision | ABSTAIN | No release authorization; all switches remain OFF |

## Non-negotiable operating state

- Synthetic-only. `execution_authorized=false`.
- All ten execution/contact/data switches remain explicitly `false`.
- Inquiries: DO NOT SEND. No external contact or public communications.
- $250 is not authorized. No spend, payment intent, or payment execution.
- Honest program state remains unchanged; no sponsor selected or contacted; no funds received, committed, or spent; no families enrolled or served.
- DY11 arithmetic discrepancy remains visible: $83,536,023.72 + $15,029,767.05 = $98,565,790.77, one cent below $98,565,790.78. Preserve unresolved pending original workbook/formula precision and source hash.
- The prior $65M/$44M claim remains RETIRED_NOT_VERIFIED.

**Release rule:** all A1–A12 and B1–B8 must be PASS on the same exact candidate, with independent evidence references. Any FAIL or ABSTAIN blocks production.
