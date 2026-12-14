# W2-3 executable verification report

**Repository:** HeavenzFire/HeavenzFire  
**Branch:** feat/w2-3-pbpk-disease-layers  
**Implementation commit:** 2703a9cfa71edcca9dae8a75640a542e0ad7a8e4  
**Evidence class:** local execution, not biological validation  
**Test command:** `python -m unittest discover -s tests -v`  
**Local result:** PASS — 11 tests, 0 failures, exit code 0  
**Runtime:** Python 3.13.5, NumPy 2.3.5, SciPy 1.17.0

## Measured numerical checks

- PBPK fixture: 10 µmol initial central amount, 0.4 µmol/day input, 5-day horizon, 5,001 output samples.
- Integrated input: 2.000000000 µmol.
- Renal elimination: 1.601488988 µmol.
- Liver intracellular metabolism: 4.154359478 µmol.
- Tumor intracellular metabolism: 0.000000000 µmol.
- Change in modeled body amount: -3.755846793 µmol.
- Mass-balance residual: -1.67304607e-06 µmol.
- Normalized mass-balance residual: 1.67304607e-07.
- BDF/Radau maximum absolute state difference on one 7-state PK fixture, 301 common output times over 3 days: 1.07638692e-07 µmol.
- BDF work on the 5-day mass-balance fixture: nfev=1727, njev=2, nlu=125.

## Test coverage

1. PK zero-state/zero-input invariant.
2. PK mass-balance closure.
3. PK conservation with clearance/metabolism disabled.
4. PK BDF/Radau cross-check.
5. Tumor untreated growth and bounded resistance fraction.
6. Tumor exposure reduces viable burden in a controlled fixture.
7. HCV zero-efficacy exposure equivalence.
8. HCV production-block viral RNA decline.
9. Telomere linear division-linked shortening against analytic solution.
10. Telomere constant-length limiting case.
11. Integrated 18-state PBPK + tumor + HCV + telomere solve.

## GitHub Actions findings

- Run 49401694886 failed at dependency installation before executing the tests. The root `requirements.txt` requests `sqlite3`, a Python standard-library module with no pip distribution; it also contains unrelated TensorFlow dependency declarations.
- Corrective change: PBPK CI now installs only `requirements-pbpk.txt`, leaving the repository's root requirements untouched.
- Corrective change: workflow fetches the exact commit using Git directly rather than `actions/checkout`, avoiding the malformed existing `.gitmodules` cleanup path.
- Latest workflow commit: `cb3593ceab9d8cecdfdd6f5a6932fbdac6885c7d`.
- A successful remote rerun has not been observed yet. Do not report GitHub Actions as passing.

## Limitations

- Tests are software verification fixtures, not empirical calibration or biological validation.
- Parameters are illustrative/synthetic and are not clinical parameter recommendations.
- Mass-balance quadrature depends on output-grid density; recorded residual uses 5,001 points.
- BDF/Radau agreement is one numerical cross-check, not proof of global convergence.
- No patient data, clinical outcomes, external validation cohort, or identifiability study was used.
- No diagnosis, treatment selection, dosing, or patient-specific prediction is supported.
