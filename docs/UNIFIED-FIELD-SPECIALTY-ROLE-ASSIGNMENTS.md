# Unified Field specialty-role assignments and serial capacity plan

**Branch:** `hardbake/local-orchestrator-dots`  
**Execution policy:** sequential, measured-capacity only; no claim that configured roles are live agents.  
**Current observed ceiling:** Orchestrator `maxParallel=1`, one PeerLink peer, zero active leases. The last workstation audit showed 0.52 GiB free RAM (93% memory load). No concurrency increase is authorized by these measurements.

## Logical role assignments

The sixteen entries below are specialty roles in one dependency-DAG runner. They are not sixteen independent service processes or sixteen simultaneously running agents.

| Role | Assigned responsibility | Prerequisites |
|---|---|---|
| Architect | Component boundaries, interfaces, smallest viable design | none |
| Planner | Ordered implementation steps, dependencies, observable checkpoints | Architect |
| Researcher | Repository evidence, exact source paths, unknowns, assumptions | Architect |
| Requirements | Testable acceptance criteria with pass/fail conditions | Architect |
| Designer | Component interfaces, API schemas, failure-state behavior | Requirements |
| Builder | Minimal proposed changes; never claim edits without proof | Planner, Designer |
| Integrator | Contract compatibility and integration boundaries | Builder |
| Test Engineer | Executable regression cases and expected assertions | Builder |
| Security Reviewer | Trust boundaries, threats, concrete mitigations | Designer |
| Adversarial Verifier | Abuse cases, negative tests, falsifiable failure conditions | Builder, Security Reviewer |
| Reliability Engineer | Timeouts, retries, idempotency, crash recovery | Designer, Builder |
| Performance Analyst | Reproducible latency, throughput, token, memory benchmarks | Test Engineer |
| Documentation | Operator runbook, usage, limitations | Builder |
| Evidence Auditor | Verified / unverified / contradicted claim classification | Test Engineer, Adversarial Verifier |
| Release Manager | Release gates, rollback, evidence-backed go/no-go | Integrator, Evidence Auditor, Documentation |
| Synthesis | Cross-role agreement, conflicts, risks, prioritized next steps | Researcher, Requirements, Integrator, Test Engineer, Security Reviewer, Adversarial Verifier, Reliability Engineer, Performance Analyst, Documentation, Evidence Auditor, Release Manager |

## Dispatch policy under current capacity

- Run one model invocation at a time (`maxParallel=1`); keep the DAG dependency order.
- Keep each role's output isolated and labeled by role ID, source commit, prompt version, and model identity.
- Do not treat a role's completion as factual approval. The output is unverified until an independent evidence review passes.
- A failed or review-required prerequisite blocks dependent roles. Do not bypass the DAG merely to inflate the completed count.
- Do not add parallel local workers while free RAM is below the configured safety reserve, worker isolation is unattested, or the Orchestrator reports only one slot.
- Additional capacity requires a fresh RAM/process measurement, a measured concurrency benchmark, an attested isolation boundary, and a new explicit capacity approval.

## Latest measured role-run evidence

GitHub Actions run **52087363412**, artifact **17967805153**, model `qwen2.5:1.5b`, `maxParallel=1`:

| Result | Count |
|---|---:|
| Roles attempted | 16 |
| Completed / structurally usable | 4 |
| Review required | 2 |
| Blocked by prerequisite failure | 10 |
| Execution errors | 0 |
| Overall role quality gate | **ABSTAIN / not passed** |

The four completed roles were Architect, Requirements, Designer, and Security Reviewer. Planner and Researcher were review-required; downstream roles were blocked. The artifact shows that Planner emitted the required three fields as separate lines rather than the single pipe-delimited line the validator accepted. Researcher did not provide exact source paths, so its rejection was correct. The model also made unsupported repository/CI assertions; semantic review remains mandatory.

## Refinement applied

The Planner validator and prompt were refined to accept either:
1. three compact pipe-delimited rows; or
2. three explicit three-line blocks containing STEP, DEPENDS ON, and CHECKPOINT.

The validation still requires exactly three ordered steps, non-empty actions, explicit dependencies, and observable checkpoints. Missing fields or reordered steps remain rejected. A regression test was added for both valid formats and invalid/incomplete blocks.

The 16-role workflow's push filter now includes this branch, in addition to `main`, so future branch commits affecting the role runner can trigger its CI. Subsequent cloud verification on commit `ede50c756390d65b317efca655d3463c8b2be5a9`:
- Unified Field 16-role workflow run `52150837970`: **113/113 tests passed**, 0 failed across six suites; Windows PowerShell 5.1 parser and MicroSandbox container acceptance also passed.
- Dots bounded service-arm run `52150837974`: validation shard **58/58 passed**; aggregate **179/179 tests passed**, 0 failed; six arms = 4 PASS / 2 ABSTAIN / 0 FAIL; evidence ledger verified, final record hash `85b965a00d1f74a29c0a2006666ff8867028600739fe6c985fe373b1b8860c60`.
- Unified Field integration run `52150837972` and Local Orchestrator run `52150837892` both completed successfully.

These are deterministic CI/regression checks, not a fresh live 16-role inference run. The latest measured live-model diagnostic remains 4 completed / 2 review-required / 10 blocked, with the role quality gate not passed. Semantic review is still required.

## Release decision

Keep `maxParallel=1`. Keep the overall quality gate closed until a new cloud run proves all required role outputs are specific and an independent reviewer verifies the evidence. Do not count blocked roles as completed, and do not advertise sixteen running agents.
