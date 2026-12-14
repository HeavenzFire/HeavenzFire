# W2-3 Muse verification record

**Repository:** `HeavenzFire/HeavenzFire`  
**Branch:** `feat/w2-3-pbpk-disease-layers`  
**Implementation:** `pbpk/models.py`, `pbpk/perfusion.py`  
**Tests:** `tests/test_models.py`  
**Evidence:** `evidence/pbpk-disease-layers/0.1.0/local-run-2026-12-14/`  
**Verifier:** Muse (independent review not yet performed)  
**Review status:** NOT YET VERIFIED  
**Merge authority:** Zach only; no merge to main.

## GPT implementation evidence (not Muse sign-off)

- Shared PBPK implementation: 7 amount states (central, liver vascular/ISF/cell, tumor vascular/ISF/cell).
- Disease models: tumor viable/necrotic/resistance; HCV target/infected/RNA; telomere length/division/telomerase/proliferating/senescent populations.
- Baseline hybrid: 18 ODE states.
- Perfusion-enabled hybrid: 19 ODE states; tumor perfused fraction scales tumor flow and PS; measured perfusion fixture moved from 0.500000 to 0.190446547 over 5 days under its declared hypoxia fixture.
- Local command: `python -m unittest discover -s tests -v`
- Measured local result: 12 passed, 0 failed, exit code 0.
- Normalized PBPK mass-balance residual: 1.67304607e-07 on the 5,001-point fixture.
- BDF/Radau max absolute difference: 1.07638692e-07 µmol on one 301-point PK fixture.
- First GitHub Actions run 49401694886 failed before tests due the pre-existing root requirements file attempting to pip-install stdlib `sqlite3`. CI now uses isolated `requirements-pbpk.txt` and direct Git fetch. Corrected run 49402951633 failed at test stage: malformed delimiter in baseline hybrid solver and unrelated repository-wide tests were imported. Fixes committed: syntax correction b0e0427956ef9fd109b5fd71ba5c079355c28e63; workflow now scopes to test_models.py in 9581fd4f64fe3a3ae4a985b610e4aa28abec8368. Run 49403712309 failed at import because solve_hcv evaluated HCVParameters() before the class declaration. Fixed in 7de9cda23dd9502dde2f14bd1a0858ed1621568c by deferring default construction. Successful remote CI run 49404067130 (run #41) tested commit 42951d30cd61fdad4348c20640f50e8d65c8353f: 12/12 PBPK tests passed on Python 3.11.18, NumPy 2.4.6, SciPy 1.17.1. Independent Muse scientific review and Zach approval remain pending.
- These results are software verification only. No empirical calibration or biological validation is claimed.

## Independent verification gates

- [ ] G0 schema/unit/provenance audit — partial evidence only; automated dimensional analysis is missing.
- [ ] G1 mass-balance, positivity, solver and reproducibility — local and remote 12-test suites pass; broader positivity/stiffness tests and independent scientific review remain pending.
- [ ] G2 structural limiting cases and coupling ablations — partial limiting-case tests; full ablation matrix pending.
- [ ] G3 identifiability and parameter-correlation report — blocked: no traceable calibration dataset.
- [ ] G4 prespecified held-out predictive validation — blocked: no independent empirical dataset.
- [ ] G5 independent domain review and Zach approval — pending.

## Review findings

Record each finding with severity, exact path/line, reproduction command, expected result, observed result, and evidence artifact path. A checklist item is not complete without an attached evidence reference.

## Explicit non-claims

- The executable implementation is a research scaffold, not a clinically validated model.
- No clinical recommendations, treatment selection, dosing, diagnosis, or patient-level prediction are permitted.
- Synthetic fixtures are not biological evidence.
- Passing numerical tests does not establish biological validity.
- No merge or promotion is authorized by this checklist.
