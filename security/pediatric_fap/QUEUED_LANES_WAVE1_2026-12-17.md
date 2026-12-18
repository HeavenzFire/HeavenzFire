# Queued lanes: dispatch ledger and Wave-1 artifacts (2026-12-17)

Status: BRANCH-ONLY / DRAFT / SYNTHETIC DATA ONLY
Branch: pediatric/asset-guard-coordinator-20261217
Base head read before write: f78c84868ad027e589c1d4f8903a434ca8540d54
Source: WORKSTREAM_REGISTER_48.md

Guardrails: no contact, merge, main write, spend, post, deploy, payment, or delete. No PHI and no real family, sponsor, hospital, or vendor data. Nothing here authorizes outreach, fundraising, clinical advice, eligibility decisions, or production use.

## Dispatched vs queued

Register at base head: 12 EXECUTED (W08-W10, W12, W15, W16, W18-W23), 11 BASELINE-VERIFIED (W01-W06, W11, W14, W30, W34, W35), 24 QUEUED, 1 BLOCKED (W17 Texas pilot readiness, NO-GO), 0 DISPATCHED GPT agents.

This file dispatches all 24 queued lanes into three branch-only waves. DISPATCHED means assigned an order, next artifact, and acceptance test; it does not mean completed and does not claim independent agents are running. One sequential coordinator model remains in force. Six Wave-1 lanes receive a completed spec artifact below and may be reconciled to EXECUTED; the other 18 stay DISPATCHED until their artifact passes acceptance. Register rows are not edited by this commit; a follow-up reconciliation commit must re-read HEAD first.

### Wave 1 - foundations, artifacts in this file

| Lane | Artifact here | Acceptance |
|---|---|---|
| W07 Privacy/minimal data | Minimization rules, section 1 | Every field maps to a decision or is rejected |
| W13 Independent verification | Verifier checklist, section 2 | Separate recomputation, fail-closed on mismatch |
| W31 Capability registry | Registry schema, section 3 | Canonical IDs, typed I/O, side-effect and risk labels |
| W33 Delegation boundaries | Delegation rules, section 4 | Limited scope, expiry, revocation, no amplification |
| W39 Privacy threat review | Data-flow and third-party map, section 5 | No-telemetry default; empty vendor inventory |
| W47 Operational metrics | Metrics spec, section 6 | Aggregates only, no profiling or telemetry |

### Wave 2 - protection and coordination, dispatched

| Lane | Next artifact | Acceptance |
|---|---|---|
| W24 Restore rehearsal | Synthetic restore simulation plan | Expected-hash checks, rollback evidence, no live disk writes |
| W25 Filesystem safety boundary | Path/TOCTOU test plan | Regular-file checks, bounded resource use |
| W26 Asset inventory | Local-only inventory schema | Provenance fields, owner-controlled export only |
| W27 Configuration integrity | Signed config proposal spec | Drift detection and rollback plan |
| W28 Secrets hygiene | Redaction and rotation procedure | No private-key persistence; scanner rules listed |
| W29 Supply-chain integrity | Dependency inventory format | Pinned actions, provenance, vulnerability review |
| W32 Authorization policy map | Principal/action/resource matrix | Deny-overrides tests specified |
| W36 Worker isolation | Isolation test spec | Least privilege, bounded budgets, synthetic tests |
| W37 Consent and guardianship | Consent lifecycle spec | Authority provenance, scope, expiry, withdrawal |

### Wave 3 - governance and assurance, dispatched

| Lane | Next artifact | Acceptance |
|---|---|---|
| W38 Data subject access | Local export/correction workflow | Provenance-preserving records |
| W40 Texas compliance map | Issue register draft | Solicitation, privacy, child-safety, fiscal-sponsor issues; qualified review flagged |
| W41 Sponsor diligence | Criteria and questions draft | Draft only, no recipient, no contact |
| W42 Pilot operations | Staffing/escalation/go-no-go draft | W17 NO-GO remains until external approvals |
| W43 Family communications | Accessible notice templates, NOT SENT | No misleading certainty; no send path |
| W44 Complaints and appeals | Human-review process draft | Correction, escalation, non-retaliation |
| W45 Adversarial regression | Synthetic abuse-case list | Negative-path and fuzz cases specified |
| W46 Independent security review | Findings-register format | Separate reviewer role; remediation evidence fields |
| W48 Release/evidence gate | Evidence-gate checklist | Exact HEAD, CI SHA, test counts, limitations, no-deploy gate |

Count check: 6 + 9 + 9 = 24 dispatched. W17 remains BLOCKED. Executed and baseline-verified lanes are unchanged.

## Wave-1 artifacts (synthetic only)

### 1. W07 Privacy/minimal data

- Prefer bands over exact values and document types over document images.
- Every field must name the decision it changes, its data class, purpose, and retention rule, or it is rejected.
- No free-text clinical notes, no telemetry by default, no real identifiers in fixtures; synthetic case IDs use SYN-####.
- Secret/PII scanning is required before any artifact is called EXECUTED.

### 2. W13 Independent verification

- Verifier recomputes hashes and counts from artifacts, not from coordinator claims.
- Checkpoints are recorded with exact commit SHA; a green run on an earlier commit never validates a later commit.
- Any mismatch fails closed: lane returns to QUEUED with the mismatch recorded, not silently corrected.

### 3. W31 Capability registry

| Field | Rule |
|---|---|
| capability_id | Canonical, stable, never reused |
| inputs / outputs | Typed; synthetic examples only |
| side_effects | None, branch-write, or external (external requires explicit authorization) |
| risk_label | Low, medium, high, with reason |
| owner_lane | One of W01-W48 |

### 4. W33 Delegation boundaries

- Delegation is explicit, scoped to named capabilities, and time-boxed with expiry.
- Revocation takes effect before the next claim; expired delegation fails closed.
- No privilege amplification: a delegate can never grant broader scope than it holds.
- Every delegated action records delegator, delegate, scope, and evidence link.

### 5. W39 Privacy threat review

| Flow | Data class | Purpose | Retention |
|---|---|---|---|
| Synthetic intake | Synthetic profile | Test decision inputs | Delete after test run |
| Eligibility simulation | Income band | Exercise thresholds | Session only |
| Audit log | Event metadata | Prove decision path | Append-only, no PHI fields |
| Metrics export | Aggregates | Reliability measurement | Small cells suppressed |

Third-party inventory: empty by default. Listing a vendor never approves it; approval needs evidence link, data classes, region, BAA/DPA status, and owner role. No vendor is contacted from this branch. No-telemetry verification: outbound calls are enumerated and default-deny.

### 6. W47 Operational metrics

| Metric | Definition | Gaming risk |
|---|---|---|
| Decision completeness | Completed synthetic simulations / started | Excluding hard cases |
| Checklist accuracy | Correct document types / all requests | Requesting everything |
| CI exact-HEAD rate | Runs matching branch HEAD / all cited runs | Citing stale green runs |
| Incident drill closure | Closed tabletop actions / opened | Closing without evidence |

Aggregates only, small cells suppressed, no behavioral profiling, no telemetry, no external reporting from this branch, no targets until a baseline exists.

## Reconciliation checklist (next branch commit)

1. Re-read branch HEAD; stop and re-verify if it moved from the base above plus this commit.
2. Update register: Wave-1 six to EXECUTED (spec artifact), Wave-2/3 eighteen to DISPATCHED, W17 stays BLOCKED.
3. Ledger must sum to 48: 18 executed + 11 baseline-verified + 18 dispatched + 0 queued + 1 blocked.
4. Link this file from the register. No merge, main, contact, spend, post, deploy, payment, or delete.
