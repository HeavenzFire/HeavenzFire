# 36-Point Field / 16-Role Integration Test Record

Date: 2026-12-07
Scope: local, read-only evidence handoff into the existing 16-role DAG.
No orchestrator source or test files were modified by this experiment.

## Inputs verified

- 36-point field report SHA-256:
  db3298493290593ff5aa141f57b8e690a31eeb368ef3502aa245e8d8732895a7
- 36-point state SHA-256:
  012bdc89f057343a935abe0a671380f2e067bd517b69e422b9de5ae0987b6263
- Topology comparison report SHA-256:
  4e384c331268186f90bc90403a715b0b8d8a73714fbfbf7a1c9ad4881eafcfc0
- The adapter recomputes the report and state hashes before generating the
  context packet. It also verifies the comparative report digest and required
  baseline candidates.

## Comparative benchmark

All candidates use the same 36-node initial state and synchronous update rule.

| Graph | Edges | Iterations | Median solver time |
|---|---:|---:|---:|
| Gyroid-braid | 177 | 92 | 0.641 ms |
| Ring | 36 | 134 | 0.410 ms |
| Complete | 630 | 44 | 0.390 ms |

The candidate converged in fewer iterations than the ring but more than the
complete graph. Its measured median solver time was higher than both controls.
This is one small synthetic workload, not a general performance result.

## 16-role run A: full context packet before budget compaction

Report:
reports/runs/sixteen-role-2026-12-07T02-05-39-550Z.json

- 14 completed, 1 review_required, 1 blocked, 0 execution failures.
- Researcher did not satisfy its role-specific output contract.
- Synthesis was correctly blocked by the Researcher dependency.
- Checkpoint journal integrity was valid; 31 events and 16 terminal role
  records were present.
- Overall status: review_required; quality gate false.

## 16-role run B: compact 324-character evidence packet

Report:
reports/runs/sixteen-role-2026-12-07T02-07-21-926Z.json

- 3 completed, 1 review_required, 12 blocked, 0 execution failures.
- Researcher passed its structural output contract after the evidence packet
  was compacted to fit the orchestrator's 350-character goal budget.
- Requirements returned only one generic requirement and failed the
  grounded/distinct-three-requirement validator.
- Downstream roles were correctly blocked.
- Overall status: review_required; quality gate false.

## Diagnosis

The existing orchestrator truncates goal context to 350 characters for
non-builder roles. The initial evidence packet exceeded that budget, so the
Researcher did not receive the full metrics. The compact adapter corrected
that context-delivery defect for the Researcher role.

The second run shows a separate capability/contract issue: the local
heavenzfire-qwen-0.5b model did not produce three distinct, grounded
requirements. The validator correctly rejected the response rather than
marking it complete. The Ollama endpoint on 127.0.0.1:11434 was unavailable
during this test; the gateway exposed heavenzfire-qwen-0.5b.

## Decision

HOLD. Do not weaken role validators to force a green run. Do not treat
structural role completion or policy fallback text as independent semantic
verification. The next useful experiment is to make a stronger local model
available, then rerun the same fixed evidence packet and compare accepted
role-output rate, latency, and checkpoint integrity.

The 36-point simulation, benchmark, adapter, and 55-test AZRAEL regression
suite remain separate from this orchestration quality gate.
