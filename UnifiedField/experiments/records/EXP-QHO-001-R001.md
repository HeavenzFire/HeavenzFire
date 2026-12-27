# EXP-QHO-001-R001 — CI repeatability record

**Experiment:** EXP-QHO-001  
**Run ID:** EXP-QHO-001-R001  
**Protocol:** 1.0  
**Execution date:** 2026-12-11  
**Evidence status:** REPEATED NUMERICAL REGRESSION / DETERMINISM CHECK PASSED  
**GitHub Actions run:** [48852809375](https://github.com/HeavenzFire/HeavenzFire/actions/runs/48852809375)  
**Code commit:** `b8e7cde8bba9d7a4f7af36f9fc74eca4ca8807a0`  
**Branch:** `research/engagement-charter`

## Environment

- Runner: GitHub-hosted `ubuntu-latest`
- Python: CPython 3.12.16
- NumPy: 2.2.6
- Node.js: 22
- BLAS/OpenMP thread caps for numerical test: 1
- Source code was checked out at the commit above.

## Results

### Quantum numerical suite

The six existing tests passed in each of three independent process invocations:

| Repetition | Tests | Passed | Failed |
|---:|---:|---:|---:|
| 1 | 6 | 6 | 0 |
| 2 | 6 | 6 | 0 |
| 3 | 6 | 6 | 0 |
| **Total executions** | **18** | **18** | **0** |

Checks covered normalized states, increasing energy levels, grid-refinement convergence, analytic ground-state energy/position width, parameter scaling/sweeps, and invalid-parameter rejection.

### Deterministic output comparison

The reference solver was executed three times with the same configuration: 301 grid points, four states, and default dimensionless parameters.

All three canonical JSON outputs were byte-identical:

```text
55b1a87546d5cc424d603b5ef7b033fd18997f2dcfd65543c5fee1b75b29699c  qho-1.json
55b1a87546d5cc424d603b5ef7b033fd18997f2dcfd65543c5fee1b75b29699c  qho-2.json
55b1a87546d5cc424d603b5ef7b033fd18997f2dcfd65543c5fee1b75b29699c  qho-3.json
```

### AGQI and AgentHive orchestration regressions

The combined Node test command completed three times:

| Repetition | Tests | Passed | Failed |
|---:|---:|---:|---:|
| 1 | 28 | 28 | 0 |
| 2 | 28 | 28 | 0 |
| 3 | 28 | 28 | 0 |
| **Total executions** | **84** | **84** | **0** |

Syntax checks for AGQI, AgentHive, and the 16-role orchestrator also passed.

## Warnings and follow-up

- Both jobs concluded successfully, but the checkout action emitted a post-job cleanup warning: `No url found for submodule path 'planetary-mesh-global' in .gitmodules`. This did not change the job conclusion, but repository submodule metadata should be inspected and repaired in a separate change.
- GitHub emitted a Node.js 20 deprecation warning for the pinned checkout/setup actions. Update to supported Node 24-compatible action releases in a separately reviewed maintenance change.
- No workflow artifact was uploaded; the hashes and test summaries are preserved here and in the workflow logs.

## Interpretation

This record supports repeatability of the existing software tests and deterministic output for one fixed numerical configuration on the recorded runner. It does **not** establish experimental physics validation, a new physical theory, quantum hardware execution, quantum advantage, or broad correctness for arbitrary potentials. The PBPK model is outside this run and remains subject to its separate independent-validation gate.
