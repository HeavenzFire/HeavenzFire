# W2-3 executable verification report

**Repository:** HeavenzFire/HeavenzFire  
**Branch:** feat/w2-3-pbpk-disease-layers  
**PBPK core commit:** 2703a9cfa71edcca9dae8a75640a542e0ad7a8e4  
**Dynamic tumor-perfusion commit:** 815ec8de194dde59250438ae3fc3be9a6b9b408b  
**Test commit:** 26a6050323ea72b7f4951a4485cba2d728fe9a94  
**Test command:** `python -m unittest discover -s tests -v`  
**Local result:** PASS — 12 tests, 0 failures, exit code 0  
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
- Dynamic perfusion fixture: baseline perfused fraction 0.500000; final fraction 0.190446547 after 5 days under declared hypoxic fraction 1.0, loss rate 0.2/day, recovery rate 0.01/day; BDF success, nfev=1505.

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
12. Integrated 19-state perfusion-enabled hybrid; hypoxia changes perfused fraction and dynamically scales tumor flow/PS.

## GitHub Actions findings

- Initial run 49401694886 failed before test execution because the repository root `requirements.txt` asks pip to install `sqlite3`, a Python standard-library module.
- PBPK workflow now installs isolated `requirements-pbpk.txt` and fetches the exact commit using Git directly, avoiding the malformed repository submodule cleanup path.
- Corrected workflow run: 49402951633, triggered for test commit 26a6050323ea72b7f4951a4485cba2d728fe9a94. Status was in progress at evidence capture; do not call remote CI passing until completed successfully.

## Limitations

- Tests are software verification fixtures, not empirical calibration or biological validation.
- Parameters are illustrative/synthetic and are not clinical parameter recommendations.
- Mass-balance quadrature depends on output-grid density; recorded residual uses 5,001 points.
- BDF/Radau agreement is one numerical cross-check, not proof of global convergence.
- No patient data, clinical outcomes, external validation cohort, or identifiability study was used.
- No diagnosis, treatment selection, dosing, or patient-specific prediction is supported.


## Successful remote CI evidence

- GitHub Actions run: 49404067130 (run #41), conclusion SUCCESS.
- Tested source commit: `42951d30cd61fdad4348c20640f50e8d65c8353f`.
- Runner: Python 3.11.18, NumPy 2.4.6, SciPy 1.17.1.
- Command: `python -m unittest discover -s tests -p 'test_models.py' -v`.
- Result: 12 tests passed, 0 failures; test execution 0.400 seconds.
- Both dependency installation and the targeted PBPK suite completed successfully.
