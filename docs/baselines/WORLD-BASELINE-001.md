# WORLD-BASELINE-001 — Verified Human-Protective Infrastructure

**Status:** Proposed baseline; not yet independently ratified  
**Version:** 1.0.0  
**Created:** 2026-12-07  
**Repository:** `HeavenzFire/HeavenzFire`  
**Branch:** `docs/world-baseline-001-human-protective`  
**Scope:** Unified Field, PeerLink, Leviathan, orchestration, recovery, and Children First / human-protection R&D  
**Authority:** This document defines measurement and release gates. It does not certify any implementation, deployment, or real-world outcome.

## 1. Mission and governing rule

Build infrastructure that demonstrably increases human agency, safety, privacy, continuity, and fair access while reducing avoidable extraction of labor, attention, time, data, health, and economic security.

**Evidence before assertion. No human-impact claim is accepted from a builder summary alone.** A system is not protective merely because it records harm, labels a state as safe, or passes synthetic tests.

## 2. Evidence states

Every claim and metric MUST carry one state:

- **UNMEASURED** — no suitable observation exists.
- **ASSERTED** — reported by a builder, operator, vendor, model, or task payload; not independently corroborated.
- **REPRODUCED** — an independent reviewer repeated the documented procedure and observed the result in a stated environment.
- **CORROBORATED** — independent evidence from a second source or method agrees within stated tolerances.
- **FIELD-VALIDATED** — measured in a real deployment with consent, safety review, defined cohort, and an appropriate comparison.
- **REJECTED** — evidence contradicts the claim or the method is invalid.

A green CI result is evidence of the checks that ran, not proof of security, durability, correctness, or human benefit. A planned command is not an executed command. A scheduled workflow is not a guaranteed real-time trigger.

## 3. Baseline domains

All domains begin at **UNMEASURED** until evidence is attached. Do not fill unknown values with estimates or synthetic benchmark numbers.

| ID | Domain | Required measures | Human-protection question |
|---|---|---|---|
| WB-01 | Reliability and continuity | availability, recovery time, recovery point, data-loss rate, failure recovery success | Does failure transfer risk or unpaid recovery work to people? |
| WB-02 | Integrity and correctness | invariant violations, duplicate effects, stale-write rejection, reconciliation errors | Can a false state cause a person to lose money, access, or recourse? |
| WB-03 | Security and authority | authn/authz coverage, privilege boundaries, secret exposure, approval provenance, audit completeness | Can a worker, model, provider, or payload authorize its own action? |
| WB-04 | Privacy and data minimization | collected fields, purpose limitation, exposure surface, deletion latency, retention compliance | Is personal data collected or retained beyond necessity? |
| WB-05 | Human outcomes and remedy | time-to-remedy, remedy completion, appeal/correction access, false-positive/negative rates | Does the system measurably improve outcomes for affected people? |
| WB-06 | Accessibility and inclusion | WCAG 2.2 AA checks where applicable, assistive-tech task completion, language coverage, low-bandwidth performance | Can people with disabilities, limited connectivity, or limited resources use it? |
| WB-07 | Labor, attention, and agency | user minutes per completed task, repeated data entry, administrative burden, opt-out friction, human override rate | Does automation reduce work or merely move it onto low-power users? |
| WB-08 | Economic fairness | user fees, unpaid labor, cost per successful outcome, benefit distribution, vendor lock-in | Who pays, who benefits, and who can leave? |
| WB-09 | Resource and environmental cost | CPU/GPU time, energy per successful task, memory, network bytes, hardware assumptions | Are resource savings measured end-to-end rather than inferred from a local microbenchmark? |
| WB-10 | Reproducibility and governance | pinned commit, environment manifest, exact commands, reviewer independence, decision log, rollback test | Can another party reproduce, challenge, and reverse the result? |

## 4. Metric record contract

Every metric record MUST include:

1. Stable metric ID and domain ID.
2. Operational definition, unit, numerator/denominator where applicable.
3. Target population, exclusions, and sampling method.
4. Test/deployment environment, hardware, OS, versions, configuration, and commit SHA.
5. Observation window, sample size, raw evidence location, and cryptographic digest where appropriate.
6. Exact command or procedure and exit status.
7. Result, uncertainty/variance, known confounders, and limitations.
8. Collector, independent reviewer, approval authority, and conflict-of-interest declaration.
9. Baseline value, target, guardrail, and rollback threshold — or explicit **NOT SET** with rationale.
10. Data classification, consent basis, retention period, deletion procedure, and access policy.

A metric without these fields is incomplete and cannot be used to claim a baseline improvement.

## 5. Independent approval and separation of duties

- A builder may submit evidence but cannot independently approve their own security-sensitive or human-impact claim.
- Models, agents, workers, providers, and task payloads are untrusted proposers; they cannot grant themselves permissions or approve their own output.
- Approval must bind to an immutable artifact digest, exact commit SHA, action scope, approver identity, timestamp, and expiry/revocation state.
- High-impact actions require a human-controlled authorization path and an independently authenticated approver.
- HMAC proves possession of a shared secret, not separation of duties: any verifier holding the HMAC key can also create valid MACs. Use independently controlled asymmetric signing or an equivalent externally governed approval service when independent authorship is required.
- Approval is scoped, revocable, time-bounded, and auditable. No approval is inferred from silence, model confidence, CI success, or a prior unrelated approval.

## 6. Human-impact safeguards

Before any real personal, child, health, financial, location, or case data is processed:

- Complete a documented privacy and threat assessment.
- Establish lawful purpose, data minimization, consent/authority, access controls, retention, deletion, and breach response.
- Use synthetic fixtures for development and CI; label them synthetic and prevent accidental production-data substitution.
- Do not make eligibility, diagnosis, enforcement, payment, or other consequential decisions solely through automated inference.
- Provide notice, human review, correction, appeal, and accessible alternatives appropriate to the use case.
- Evaluate differential error and burden across affected groups without collecting sensitive attributes unnecessarily.
- Do not expose identities, case narratives, or evidence references in public logs, metrics, issue comments, or benchmark artifacts.
- Do not claim benefit to children or vulnerable communities without field evidence, safeguarding review, and meaningful participation.

If these safeguards are absent, keep the system in synthetic/test mode and do not represent it as operational human-protection infrastructure.

## 7. Security and recovery test floor

For stateful or distributed components, test at minimum:

- duplicate submission and idempotency-key collision;
- concurrent claims, lease expiry, stale fencing token, and replay;
- crash before and after durable writes;
- partial write, disk-full, permission failure, and corrupted snapshot/journal;
- restart and restore from a verified backup;
- backup tampering, missing/wrong key, key rotation, and recovery-key separation;
- unauthorized worker/controller access and privilege escalation attempts;
- secret leakage through logs, errors, telemetry, artifacts, and CI output;
- retention boundary, deletion replay, and idempotency behavior after pruning;
- approval replay, approval for a different digest, expired/revoked approval, and approver conflict;
- privacy leakage through public endpoints, exports, support logs, and issue attachments.

Record tests that cannot be run and the environment gap. Do not imply that loopback process tests prove cross-host, power-loss, multi-region, or production durability.

## 8. Performance and efficiency protocol

- Define the user-visible outcome before optimizing.
- Compare against a pinned baseline on the same hardware, OS, runtime, workload, and configuration.
- Report warm-up, repetitions, median, dispersion (IQR or confidence interval), sample size, failures, and resource consumption.
- Include end-to-end cost: orchestration, retries, serialization, storage, networking, inference, and human intervention.
- Separate synthetic throughput from production throughput; separate microbenchmarks from system benchmarks.
- Do not claim a multiplier, speedup, energy saving, or cost reduction without reproducible paired measurements.
- A faster system that increases error, exclusion, privacy exposure, or human burden is not an improvement.

## 9. Release gates

A release may be called **BASELINE-COMPLIANT** only when all applicable gates pass:

1. Scope, threat model, data classification, and human-impact assessment are documented.
2. Exact source commit and dependency/environment versions are pinned.
3. Required tests execute on the exact commit; raw results are retained.
4. Security-sensitive approval is independent and bound to the artifact digest.
5. Privacy, retention, deletion, accessibility, and rollback controls are verified for the intended deployment.
6. Known limitations and untested failure modes are explicit.
7. An independent reviewer records ACCEPT, REVISE, or REJECT with evidence.
8. Any field-impact claim has suitable field evidence; synthetic tests cannot satisfy this gate.

A failed or missing gate means **NOT BASELINE-COMPLIANT**. Do not average away a critical failure.

## 10. Initial status — 2026-12-07

The initial register is intentionally unmeasured. Existing repository work includes PeerLink recovery, retention, backup, signing, and family-recovery evidence-contract changes. Their PR descriptions and CI links are leads for review, not independent proof of the complete baseline.

Specific current evidence boundaries:

- PeerLink PR #218 reports Linux and Windows CI recovery tests; this does not prove physical power-loss durability, cross-host disaster recovery, or the user's local machine.
- PeerLink PR #219 documents symmetric HMAC limitations; this does not provide independent signer/verifier separation.
- Children First PR #220 explicitly states its exact-head test execution has not been performed; its tests must not be reported as passing.
- No real-world family remedy, child-safety, accessibility, labor reduction, or economic outcome is established by these artifacts.

## 11. Review and change control

Baseline revisions require a version increment, a change rationale, affected metric IDs, migration notes, and an independent review. Preserve historical observations; never overwrite a previous baseline value. Corrections must be append-only or versioned so that prior decisions remain auditable.

## 12. First implementation increment

**WB-10: Reproducible evidence register.**

Create a machine-readable metric register, validate its schema in CI, require exact commit/environment/command/evidence fields for any non-UNMEASURED state, and add tests that reject unsupported promotion from ASSERTED to REPRODUCED or FIELD-VALIDATED.

**Current decision:** PROPOSED / NOT RATIFIED.  
**Next action:** independently review this baseline against the repository's existing governance, privacy, security, and evidence contracts before implementing enforcement.
