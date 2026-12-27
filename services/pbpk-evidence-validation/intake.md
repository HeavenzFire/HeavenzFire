# Intake checklist — PBPK + Evidence Validation

Use this checklist before accepting a scope. An incomplete answer is a hold, not an implied approval.

## A. Project identity
- Customer/project identifier (pseudonym preferred):
- Repository and immutable commit:
- Model name/version:
- Intended use and explicit non-use:
- Technical owner and authorized approver:

## B. Rights and data
- Authority to provide code, model, inputs, and outputs:
- Data classification: synthetic / de-identified / confidential / PHI / other:
- Data residency and permitted processing location:
- Retention and deletion instructions:
- Third-party license restrictions:
- Is external model/API processing prohibited? Default: yes unless explicitly approved.

## C. Model and environment
- PBPK model implementation and execution entry point:
- Species/population and domain assumptions:
- Compartments, routes, parameter units, and source references:
- Solver, tolerances, integration method, and random seeds:
- OS, language/runtime, dependencies, hardware:
- Input files and expected output schema:

## D. Validation objective
- Question the engagement must answer:
- Required invariants and domain constraints:
- Reference data or analytical solution:
- Boundary/edge cases:
- Numerical tolerance and rationale:
- Reproducibility expectation:
- Known limitations and excluded claims:

## E. Acceptance and delivery
- Exact commands authorized to run:
- Required test/report format:
- Acceptance thresholds:
- Reviewer and sign-off method:
- Deadline and support boundary:
- Rollback / restore point:

## Stop conditions
Stop if rights are unclear, data handling is unauthorized, the intended use is clinical decision-making without appropriate validation and oversight, inputs cannot be versioned, or acceptance criteria cannot be made falsifiable.
