# Lab Q1 robustness — pre-registered experiment contract

Repository: HeavenzFire/HeavenzFire
Branch: lab/gyroid-q1-robustness-20261216
Base: main
Status: preset specification only; no experiment run claimed.

## First build
Freeze a versioned pass/fail preset before execution: reference operators, normalization, mesh family/resolution, excited-state sampling, random seeds, tolerances, convergence rule, numerical-stability bounds and failure taxonomy. Preserve owner-reported gyroid chi=-8 and 237/237 as unverified historical claims until source artifacts are re-fetched and independently reproduced.

## Proposed tests
`python -m unittest discover -s lab/tests -v`

Pure NumPy + Python standard library only. Include deterministic seed replay, mesh refinement, excited-state perturbation, invariant checks, tolerance-boundary and intentionally failing control cases.

## Evidence packet
Preset hash created before execution, source commit, Python/NumPy versions, seeds, mesh/state matrix, raw outputs, per-case pass/fail counts, convergence/error bounds and independent Muse rerun.

## Stop conditions
Do not tune thresholds after seeing results. Any threshold change creates a new preset version and a separately reported experiment. No Qiskit, cloud execution or telemetry.
