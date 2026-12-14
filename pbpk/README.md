# PBPK research models

Install with `python -m pip install -r requirements-pbpk.txt`.

Run verification tests with `python -m unittest discover -s tests -v`.

Core API: `solve_pk`, `solve_tumor`, `solve_hcv`, `solve_telomere`, and `solve_hybrid`.
Dynamic perfusion API: `PerfusionParameters` and `solve_hybrid_perfusion` from `pbpk.perfusion`.

The baseline hybrid integrates 18 states: 7 shared PK amounts, 3 tumor states, 3 HCV states, and 5 telomere/population states. The perfusion-enabled hybrid integrates 19 states: it adds a tumor perfused-fraction state that dynamically scales tumor blood flow and vascular-to-interstitial permeability-surface area. Liver intracellular concentration drives HCV PD; tumor intracellular concentration drives tumor PD; telomere dynamics remain uncoupled by design.

PBPK exchange uses perfusion-limited vascular exchange plus explicit permeability-limited vascular-to-interstitial and interstitial-to-cellular fluxes. A single flux ledger drives central and tissue derivatives. Parent drug is eliminated only through declared renal and intracellular metabolism sinks. The mass-balance utility integrates those sink fluxes over the solver output grid; use a sufficiently dense `t_eval` grid for tight quadrature residuals.

All values are illustrative research fixtures, not empirical or clinical parameter recommendations. This package must not be used for diagnosis, patient-specific prediction, drug selection, or dosing.
