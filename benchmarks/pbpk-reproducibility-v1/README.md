# Benchmark package 1 — PBPK reproducibility protocol

**Purpose:** make a PBPK run reproducible and auditable. This package documents reproducible PBPK emulation runs; it does not execute a physiological model or establish clinical validity.

## Inputs to freeze
Model commit; input dataset hashes; parameter/config hashes; solver and tolerances; runtime/dependency lock; hardware; random seeds; exact command; expected output schema; and declared use case.

## Procedure
1. Capture the manifest before running.
2. Execute the model using the declared command and environment.
3. Retain raw stdout/stderr, exit status, and outputs.
4. Repeat at least three times when deterministic behaviour is claimed.
5. Compare outputs using declared field-specific tolerances; do not use a universal tolerance.
6. Record all deviations, warnings, and excluded outputs.
7. Have a second operator follow the rerun instructions from a clean checkout.

## Metrics
- Run completion rate = successful runs / attempted runs.
- Reproduction rate = runs within predeclared tolerances / valid repeated runs.
- Input coverage = hashed required inputs / all required inputs.
- Evidence coverage = claims linked to retained artifacts / total claims.
- Time-to-reproduce = elapsed clean rerun time.

## Acceptance
All required inputs are hashed; command and environment are recorded; 3/3 repeated runs are within predeclared tolerances (if deterministic behaviour is claimed); and an independent operator can reproduce the packet. If the model is stochastic, use a prespecified statistical comparison instead.

## Current state
Protocol defined; no PBPK model execution performed by this package authoring session. The reported 29/29 is not imported as a benchmark result.
