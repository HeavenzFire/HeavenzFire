# Experiment Registry

This directory stores public, non-sensitive experiment protocols and result summaries. Raw or restricted datasets, patient data, credentials, and local absolute paths must remain outside this repository.

## Required run record

Every run must record:

- `experiment_id`, `run_id`, protocol version, and UTC timestamp.
- Git commit SHA and clean/dirty working-tree state.
- Runtime, operating system, dependency versions, hardware class, and resource limits.
- Input file paths relative to the repository, source/license, and SHA-256.
- Full parameter set with units, initial and boundary conditions, solver and tolerances.
- Random seed or explicit statement that the method is deterministic.
- Exact command, exit status, stdout/stderr log paths, and output SHA-256 values.
- Predeclared metrics and thresholds, result, exclusions, and reviewer.
- Evidence status and limitations.

## Naming

Use immutable run IDs such as `EXP-QHO-001-R001`. Never overwrite an existing run record. Corrections create a new run and reference the superseded run.

## First registered experiment

See [EXP-QHO-001](./EXP-QHO-001.md): numerical verification of the existing finite-difference 1D harmonic oscillator against its analytical spectrum. This is a numerical benchmark, not a physical experiment or quantum-hardware test.
