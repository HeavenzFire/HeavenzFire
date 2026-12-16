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
## Baseline path and reproducibility gap — inspected 2026-12-16

- Existing Python gyroid field: `UnifiedField/QuantumLab/quantum/geometry/gyroid_graph.py`.
- Latest path commit on the branch base: `9184594eaceb0a15db7048210a61e99eb4d375d3` (Dec 9, 2026; integrates braided nodlinks and local quantum pipeline). The file's blob SHA at that revision is `35ad45826294eab85ff1ad7cd4503d2b27adc910`.
- Related graph builder: `UnifiedField/QuantumLab/quantum/geometry/topology.py`; the current Python API defaults to `max_distance=0.35`, `max_neighbors=3`, and accepts at most 512 nodes. Those are graph-neighbor parameters, **not mesh-resolution parameters**.
- The Python gyroid field normalizes coordinates to `[0,1]` and scales them by `2π`; it returns the classical implicit field. No mesh generator, triangulation/tetrahedralization routine, mesh resolution, isovalue, mesh family, boundary condition, or excited-state sampling implementation is present in the inspected path.
- Related JavaScript control-plane implementation: `UnifiedField/FieldCore/gyroid-braid-engine.cjs`; `buildStaticManifold()` defaults to `bins=8` and four worker coordinates, with bins bounded 2..32. This is a periodic routing lookup table, not a physical mesh or Q1 mesh benchmark.
- No Q1 experiment has been run on this branch. The reported `chi=-8` and `237/237` remain unverified historical claims; they are not reproduced by the inspected code.

### Required before Q1 execution

Freeze the missing experimental inputs in a versioned preset before running anything: mesh family and generation algorithm; grid/mesh resolution and refinement sequence; domain and periodic/boundary conditions; isovalue and normalization; vertex/face/edge counts and topology checks; excited-state definition, perturbation model and sampling matrix; deterministic seeds; numerical tolerances and convergence/error criteria; and pass/fail thresholds. Record whether NumPy is actually required; the inspected gyroid graph module currently uses Python standard library only.

**Current status:** baseline path and source commit identified; Q1 mesh parameters and mesh-generation implementation are missing. The lane is blocked for numerical robustness claims until those are supplied or implemented and preregistered. No mesh result, convergence result, or pass count is claimed.
## Runnable baseline layer — 2026-12-16

Added `lab/tests/test_gyroid_field_baseline.py` and `.github/workflows/lab-gyroid-field-baseline.yml`.

The baseline suite exercises only the existing standard-library implicit gyroid field and periodic distance function:
- 13×13×13 deterministic field sample: finite values and absolute bound ≤3.
- Unit-periodicity in each coordinate.
- Cyclic permutation symmetry.
- Odd symmetry under simultaneous coordinate inversion.
- Periodic distance across unit-cell boundaries.
- Rejection of non-finite, boolean and out-of-domain coordinates.

This is a field/graph primitive baseline, **not** a mesh robustness experiment. It does not use NumPy because the inspected baseline implementation itself uses only `math`; no mesh vertices/faces, topology, excited states, refinement or convergence are measured.

### Still blocked for Q1

- Mesh generator/library and exact version.
- Mesh family (e.g. triangulated surface vs volumetric tetrahedral mesh) and construction algorithm.
- Resolution/refinement schedule and resulting vertex/edge/face counts.
- Domain extent, periodic/Dirichlet/Neumann boundary conditions, isovalue and normalization.
- Topology acceptance criteria and mesh-quality thresholds.
- Excited-state mathematical definition, perturbation operator, sampling matrix and random seeds.
- Numerical solver, tolerance, convergence/error metric and preregistered pass/fail thresholds.

Do not reinterpret the new invariant tests as the reported Q1 `chi=-8` or `237/237` result. Those historical claims remain unverified.
### Baseline CI result

- Workflow run: [49909555482](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49909555482), exact tested head `21d0858a0a93ced98dbc498e70bdd3e917ee8141`.
- **6 tests passed, 0 failed** for the gyroid implicit-field and periodic-distance invariants.
- The first run exposed a test assumption error: the field function accepts finite coordinates outside `[0,1]` because it is periodic; only the graph-distance helper enforces unit-cell bounds. The test was corrected to match the existing API contract, then passed.
- This does not constitute a mesh/Q1 run; mesh/state parameters and a mesh generator remain unavailable.