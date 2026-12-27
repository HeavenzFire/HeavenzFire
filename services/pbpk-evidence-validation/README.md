# PBPK + Evidence Validation Service

**Status:** internal service definition / pilot hypothesis. Not an offer currently open for purchase. No outreach, customer data collection, spending, or deployment is authorized by this document.

## Outcome

A bounded validation engagement that makes an existing PBPK digital-body/model result independently inspectable: inputs identified, assumptions explicit, outputs reproducible, tests traceable, limitations visible, and a handoff that can be rerun by the customer.

This service validates software and numerical evidence. It does **not** provide medical advice, clinical validation, regulatory clearance, diagnosis, treatment recommendations, or proof that a model predicts real human physiology.

## Ideal first engagement

A research or engineering team already has a PBPK model and needs a reproducible verification packet, regression baseline, or release-readiness review. The first delivery is intentionally narrow: one model version, one declared use case, one frozen input set, and one acceptance protocol.

## Standard workflow

1. **Intake and scope lock** — define the model/version, intended use, exclusions, data rights, environment, and acceptance criteria.
2. **Baseline capture** — record repository commit, dependency lock, runtime, input hashes, parameters, random seeds, commands, and baseline outputs.
3. **Validation** — run the customer's declared tests; independently inspect invariants, units, ranges, boundary cases, missingness, and reproducibility.
4. **Evidence assembly** — generate a manifest, test ledger, deviations, limitations, and signed-off result summary.
5. **Handoff** — provide rerun instructions, raw outputs, reproducible environment notes, rollback point, and unresolved risks.

## Acceptance gates

- 100% of supplied inputs and outputs have SHA-256 hashes in the packet.
- 100% of reported test counts trace to retained test output and exact commit.
- No unexplained failing test is relabeled as a pass.
- Every metric has unit, definition, source, and computation method.
- Repeated run differences are quantified; deterministic equality is not assumed.
- Zero unsupported clinical, safety, regulatory, or cost-saving claims.
- Customer data remains customer-controlled; no telemetry, advertising, or data extraction.

## Required boundaries

No PHI or regulated data in an initial pilot unless a separately reviewed lawful handling environment exists. Prefer synthetic or de-identified fixtures. No transfer to hosted AI systems without explicit customer authorization. No external contact or public case study without written customer approval.

## Current evidence caveat

A reported PBPK result of 29/29 tests passed is an input claim pending independent retrieval of the exact commit, test command, test output, and CI run. This service definition does not independently verify that result.
