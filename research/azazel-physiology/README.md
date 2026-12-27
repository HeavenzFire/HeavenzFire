# Azazel Physiology Engine — W4-3

**Status:** research prototype specification; not clinically validated.  
**Scope:** educational/research simulation of coupled physiological abstractions. Not a medical device, diagnostic system, treatment planner, or source of clinical advice.

## Governance
- Repository: HeavenzFire/HeavenzFire
- Branch: `feat/w4-3-azazel-physiology-engine`
- Branch-only; do not merge to `main`.
- GPT authors; Muse independently verifies; Zach approves.
- No clinical use and no claim of biological equivalence.

## Architecture
Five nested modeling scales are represented as interfaces, not a claim of literal quantum simulation:
1. molecular/nano: receptor binding and transport abstractions;
2. cellular/micro: signaling and metabolism;
3. tissue: exchange and local cell populations;
4. organ: lumped compartments and flows;
5. whole-body: coupled organ systems and feedback.

Subsystems: circulation, respiration, endocrine signaling, immune dynamics, metabolism, nervous signaling, homeostasis, and PBPK-compatible tissue compartments.

## Mathematical contracts
- Circulation: (CO=HR\times SV), (MAP\approx CO\times SVR), with consistent unit conversions at boundaries.
- Ventilation: (ẏ V_A=(V_T-V_D)f).
- Oxygen content: (C_{aO2}=1.34[Hb]S_{aO2}+0.003P_{aO2}), with hemoglobin g/dL and oxygen partial pressure mmHg.
- Hormone: (dH/dt=S_H-k_HH); receptor occupancy (H/(K_d+H)).
- Immune population: logistic growth plus pathogen stimulation and clearance.
- Neuron: conductance-based membrane current balance.
- Metabolism: substrate input minus uptake and production/consumption terms.
- Homeostasis: feedback error and bounded controller output.
- PBPK: organ amount balance (dA_i/dt=Q_i(C_{art}-C_{ven,i})-CL_i C_i), extended with tissue partitioning and explicit inter-compartment exchange as data permit.

The current code is intentionally a transparent minimal kernel. It does not yet implement a validated integrated whole-body model or disease-specific kinetics.

## PBPK coupling plan
Use perfusion-limited compartments first; add permeability-limited exchange only with sourced parameters. Each compartment records volume (L), blood flow (L/min), concentration (amount/L), partition coefficient (dimensionless), and clearance (L/min). Mass-balance residuals are mandatory.

Disease research modules:
- **HCV:** represent viral burden and liver inflammation as separate research state variables; do not infer individual infection status or treatment.
- **Tumor:** represent a generic tumor burden / perfusion / hypoxia coupling layer. No patient-specific prognosis.
- **Telomere:** represent average telomere-length state and a separately parameterized attrition abstraction; do not imply a direct deterministic lifespan prediction.

These modules must remain optional, isolated, versioned, and explicitly labeled as simplified until independently calibrated and externally validated.

## Evidence labels
- `SPECIFIED`: equation/interface defined.
- `IMPLEMENTED`: code exists.
- `UNIT_TESTED`: automated tests pass.
- `LITERATURE_PARAMETERIZED`: each active parameter has a traceable source, population, units, and uncertainty.
- `INTERNALLY_VALIDATED`: compared against development/reference data.
- `EXTERNALLY_VALIDATED`: tested on independent data.
- `FIT_FOR_PURPOSE`: scoped context of use assessed and approved.
- `CLINICAL_VALIDATION`: not claimed and out of scope.

A physiological reference interval is not a model-validation target by itself. Validation requires an explicit context of use, traceable datasets, prospective acceptance criteria, uncertainty/sensitivity analysis, and independent evaluation.

## Validation plan
1. dimensional and unit tests;
2. conservation and positivity tests;
3. limiting-case tests and solver convergence;
4. parameter provenance and uncertainty distributions;
5. comparison with published reference datasets;
6. external validation on independent datasets;
7. documented applicability assessment for each intended research question.

## References
- FDA, *Physiologically Based Pharmacokinetic Analyses—Format and Content Guidance for Industry* (2018): https://www.fda.gov/regulatory-information/search-fda-guidance-documents/physiologically-based-pharmacokinetic-analyses-format-and-content-guidance-industry
- Chenel et al., *Best Practices in Physiologically Based Pharmacokinetic (PBPK) Modeling* (2026): https://pmc.ncbi.nlm.nih.gov/articles/PMC13332702/
- EMA, *Guideline on the reporting of physiologically based pharmacokinetic (PBPK) modelling and simulation*: https://www.ema.europa.eu/en/documents/scientific-guideline/guideline-reporting-physiologically-based-pharmacokinetic-pbpk-modelling-and-simulation_en.pdf

## Current honest status
The specification and initial numerical kernel are being established on this branch. No literature-range validation, external validation, disease-specific calibration, or clinical qualification is claimed.
