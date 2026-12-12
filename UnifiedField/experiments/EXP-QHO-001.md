# EXP-QHO-001 — Finite-difference harmonic oscillator baseline

**Protocol version:** 1.0  
**Status:** NUMERICALLY_CHECKED target; execution results must be attached to a specific commit/run.  
**Implementation:** `UnifiedField/quantum/soft_bowl.py`  
**Tests:** `UnifiedField/quantum/tests/test_soft_bowl.py`

## Question

Does the current second-order finite-difference solver reproduce the known low-energy spectrum and normalized eigenstates of the one-dimensional quantum harmonic oscillator, within predeclared numerical tolerances?

## Hypothesis

For fixed dimensionless configuration and a sufficiently large spatial domain, grid refinement reduces the relative energy error against (E_n=(n+1/2)\hbar\omega), while discrete eigenstate norms remain one and eigenvalues remain ordered.

## Baseline equations

[
H=-\frac{\hbar^2}{2m}\frac{d^2}{dx^2}+\frac12m\omega^2x^2
\qquad
E_n=(n+\frac12)\hbar\omega
]

The implementation uses a second-order central finite difference on a finite interval with Dirichlet boundary conditions.

## Procedure

1. Run the unit suite in `test_soft_bowl.py`.
2. Repeat the full suite three times in the same pinned environment.
3. Evaluate grid sizes 101, 201, and 401 points at fixed domain (x_{max}=8).
4. Check analytic ground-state energy and position width.
5. Sweep at least three positive ((m,\omega,\hbar)) combinations.
6. Preserve the raw JSON output, command logs, dependency versions, commit SHA, and SHA-256 hashes.

## Predeclared acceptance criteria

- All computed values are finite.
- Every discrete probability norm differs from one by less than (10^{-10}).
- Energies are strictly increasing.
- Grid refinement reduces maximum relative energy error at each step.
- Finest-grid maximum relative energy error is below (2\times10^{-3}) for the existing convergence test.
- Ground-state relative energy error is below (2\times10^{-4}) for the 401-point test.
- Repeated deterministic outputs are byte-identical in the same environment.

## Interpretation limits

Passing these criteria validates selected numerical properties of this implementation for this textbook problem. It does not validate the solver for arbitrary potentials, many-body systems, real materials, or experimental data. It does not demonstrate quantum hardware, quantum advantage, entanglement, or a unified physical theory.

## Result record

No result is recorded in this protocol file. Store run-specific results as separate immutable records and link the CI run or artifact. Never write a pass claim here without the corresponding evidence.
