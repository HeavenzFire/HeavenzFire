# Azazel Disease Digital-Twin Research Engine

**Worker:** W4-8 — Azazel Research Engine  
**Status:** PROPOSED / IMPLEMENTED CONTRACT (not clinically validated)  
**Scope:** Research-only computational framework for coupled PBPK, tumor, HCV, and telomere hypotheses.

## Non-negotiable boundaries

- Research and education only. No diagnosis, prognosis, treatment selection, patient-specific dosing, clinical decision support, or care instructions.
- No real patient records, protected health information, identifiable genomic data, credentials, or private datasets in this repository or CI.
- Synthetic fixtures must be clearly labelled synthetic. Never imply that synthetic output is measured clinical evidence.
- No claims of clinical validity, therapeutic efficacy, or individual prediction from software tests.
- Human-subject data require appropriate ethics review, consent/authority, privacy controls, and approved governance outside this repository.
- A model result is not evidence of causality. Hypotheses must be falsifiable and compared with competing explanations.

## Architecture

`Research protocol → provenance/data intake → typed parameter registry → PBPK core ↔ disease modules → experiment runner → uncertainty/sensitivity → validation report → immutable run ledger`

The PBPK core owns systemic mass balance. Disease modules expose typed coupling terms and may not silently mutate shared state. Every exchange carries a quantity, unit, compartment, timestamp, uncertainty, and source identifier.

### PBPK core

For tissue compartment (i), a research starting point is:

`dA_i/dt = Σ_j(Q_ji C_j - Q_ij C_i) + PS_i(C_art - C_i) - CL_i C_i + R_i`

- (A_i): amount (mg); (C_i=A_i/V_i) (mg/L); (Q): blood flow (L/h); (PS_i): permeability-surface clearance (L/h); (CL_i): clearance (L/h); (R_i): net formation/input (mg/h).
- Plasma and tissue compartments must conserve mass except for explicitly represented input, metabolism, elimination, or reaction terms.
- Use explicit well-stirred, permeability-limited, or other documented tissue assumptions. Do not mix formulations without declaring the interface.
- Tumor perfusion, vascular permeability, binding, and interstitial transport are uncertain, context-dependent parameters—not universal constants.

### Tumor module

A minimal exploratory burden state may use logistic growth with exposure-mediated loss:

`dB/dt = r B (1 - B/K) - k_E C_t B`

- (B): declared burden proxy (e.g. mm³ only if the mapping is defined); (r): 1/h; (K): same burden unit; (C_t): mg/L; (k_E): L/(mg·h).
- This is a deliberately coarse phenomenological hypothesis, not a validated tumor-growth law.
- Optional states (hypoxia, viable fraction, necrosis, vascular density, resistant subpopulation) must be separately parameterized and validated before interpretation.
- Couple tumor perfusion/partitioning to PBPK through named, unit-bearing exchange parameters; do not equate plasma exposure with tumor exposure.

### HCV module

A minimal target-cell/viral-kinetics hypothesis is:

`dT/dt = λ - d_T T - β V T`  
`dI/dt = β V T - δ I`  
`dV/dt = p I - c V`

- (T,I): target/infected-cell densities (cells/mL); (V): viral concentration (declared assay unit/mL); (λ): cells/(mL·h); (d_T,δ,c): 1/h; (β): (viral-unit/mL)⁻¹·h⁻¹; (p): viral-unit/(cell·h).
- These equations are a simplified research scaffold. HCV biology, intracellular replication, immune response, treatment effects, and liver heterogeneity require additional evidence-backed states.
- Do not infer patient infectivity, treatment response, or clearance from this module.

### Telomere module

A population-average exploratory update is:

`L(t+Δt) = L(t) - s_div·N_div + τ_tel·A_tel·Δt`

- (L): base pairs (bp); (s_div): bp/division; (N_div): divisions over interval (dimensionless count); (τ_tel): bp/h; (A_tel): declared dimensionless telomerase-activity proxy.
- Cell-type composition, measurement method, age effects, replication history, and assay error must be explicit covariates or limitations.
- A bulk mean cannot be interpreted as an individual's cellular state or used to infer lifespan.

## Cross-module coupling contract

| Producer | Consumer | Typed exchange | Required guard |
|---|---|---|---|
| PBPK | Tumor | tumor interstitial concentration (mg/L), perfusion (L/h), partition coefficient (dimensionless) | Distinguish plasma vs tissue; propagate uncertainty |
| Tumor | PBPK | declared vascular/perfusion modifier (dimensionless, bounded) | Bounded, versioned feedback; no hidden mass source |
| PBPK | HCV/liver | hepatic exposure (mg/L), hepatic blood flow (L/h), clearance terms (L/h) | Separate parent/metabolite and viral states |
| HCV | physiology/PBPK | optional inflammation/fibrosis modifier (dimensionless) | Hypothesis only; calibrated evidence required |
| Cell-turnover model | Telomere | divisions per cell/time (1/h or events/h) | Cell-type-specific state |
| Telomere | Cell-turnover model | senescence propensity (dimensionless probability/hazard definition) | Do not assert causal effect without validation |

All feedback loops require explicit update order, solver coupling strategy, stability checks, and ablation tests. If a module is disabled, its contribution must be zero or a documented baseline—not silently imputed.

## Research workflow

1. Register a falsifiable hypothesis and at least one competing explanation.
2. Freeze model version, code commit, parameter set, solver, tolerances, seeds, and dataset manifest before running.
3. Classify every datum as measured, literature-derived, fitted, prior, assumed, or synthetic.
4. Record source URL/DOI, license/permission, version/date, SHA-256, transformation code, and exclusion rules.
5. Split calibration, model-selection, and untouched validation data before tuning. Never relabel training data as validation.
6. Run dimensional checks, conservation checks, solver convergence, parameter identifiability, sensitivity, and uncertainty analysis.
7. Report negative results and failed runs. Never overwrite run records.
8. Publish claims only at the evidence level actually achieved.

## Validation ladder

- **Contract-tested:** schema, units, provenance and safety invariants pass.
- **Numerically checked:** conservation, dimensional consistency, manufactured solutions, convergence and solver cross-checks pass.
- **Reproduced:** a published result is reproduced from legitimately obtained, versioned inputs and documented methods.
- **Independently validated:** predeclared predictions evaluated against untouched, independent data.
- **Clinically qualified:** explicitly out of scope; requires separate clinical, regulatory, ethical and quality-system governance.

A green unit-test suite does not validate biology. A good fit does not establish identifiability, causality, or predictive validity.

## Experiment design requirements

Every experiment records: hypothesis, competing model, primary endpoint, predeclared acceptance criterion, sample/data provenance, inclusion/exclusion rules, parameter priors, replicate count, solver, numerical tolerances, random seed, calibration/validation split, uncertainty method, software commit, environment, raw-output hash, and reviewer.

Use global sensitivity where feasible (e.g. Sobol indices) and local diagnostics as complements, not substitutes. Report parameter correlations, practical identifiability, posterior/prior overlap, and predictive intervals. Avoid overconfident point estimates.

## Integration and privacy

- Inputs are local, licensed, public, or explicitly authorized. Network access is deny-by-default for experiment execution.
- No telemetry or data extraction. No PHI in logs, issue trackers, pull requests, artifacts, or model prompts.
- Provenance records contain dataset identifiers and hashes, not sensitive source rows.
- Outputs to physiology/visualization components must retain model version, evidence label, units, uncertainty, and synthetic/measured status.
- The model must abstain when required units, provenance, bounds, or parameter support are missing.

## Current completion statement

This branch adds a research contract and machine-checkable metadata/safety validation. It does **not** implement a calibrated ODE solver, does **not** contain empirical HCV/tumor/telomere parameter sets, and does **not** establish biological or clinical validity. Runtime coupling remains a subsequent implementation milestone.
