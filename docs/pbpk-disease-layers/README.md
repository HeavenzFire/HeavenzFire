# W2-3 — PBPK disease-layer model specification

**Status:** research specification; branch-only; not clinically validated  
**Branch:** `feat/w2-3-pbpk-disease-layers`  
**Scope:** shared physiologically based pharmacokinetic (PBPK) scaffold with tumor, HCV, and telomere disease/process layers.

> **Safety boundary.** This is a computational research framework for hypothesis testing, software verification, and population-level mechanistic exploration. It is not a dosing tool, diagnostic model, treatment selector, or clinical decision-support system. No patient-specific recommendations may be generated. Any future translational use requires independent domain review, qualified clinical oversight, fit-for-purpose validation, and regulatory assessment.

## 1. Model contract and architecture

The implementation is a modular ODE/DAE-capable system with a shared PK core and optional disease-state modules. Every state has an explicit unit, physical interpretation, admissible domain, and provenance record. Disease modules consume local unbound concentrations or tissue exposures from the PK core; they must not silently alter systemic PK unless an explicit mechanistic feedback pathway is declared.

### 1.1 State and unit conventions

- Time: day (d); use seconds only inside transport kernels, with explicit conversion.
- Amount: micromole (µmol); volume: litre (L); concentration: µmol/L (= µM).
- Flow: L/d; clearance: L/d; permeability-surface area: L/d.
- Cell counts: cells; viral load: copies/mL or IU/mL (never mix without a calibrated conversion).
- Tumor volume: cm³; viable burden: cm³ or cells with a declared density conversion.
- Telomere length: kilobase pairs (kb); division count: divisions/cell.
- All model parameters are typed with units and provenance; no unitless hidden scaling factors.

### 1.2 Shared perfused-compartment scaffold

For each perfused tissue i, represent vascular plasma, interstitial space, and (where relevant) intracellular space. A minimal organ set is plasma/central (C), liver (L), kidney (K), tumor (T), and lumped-rest (R). Extend with explicit organs only when data support identifiability.

State amounts: A_C, A_i,v, A_i,isf, A_i,cell [µmol]. Concentrations are C=A/V [µmol/L]. Let fu,p and fu,i denote unbound fractions, Q_i blood/plasma flow [L/d], PS_i permeability-surface area [L/d], CLint,i intrinsic clearance [L/d], and V_i compartment volume [L].

Central:
dA_C/dt = Input(t) - CL_R C_C,u - Σ_i Q_i C_C,b + Σ_i Q_i C_i,v,b
          - Σ_i PS_i (C_C,u - C_i,isf,u) + return terms as defined by the vascular exchange convention.

To avoid double counting, implementation MUST choose one consistent exchange topology:
(A) perfusion-limited organ: vascular outflow is represented by Q_i(C_C,b-C_i,v,b), with a well-stirred tissue relation; OR
(B) permeability-limited organ: explicit vascular and ISF states with PS exchange. Do not combine both descriptions for the same barrier.

For the explicit permeability-limited topology:
dA_i,v/dt = Q_i(C_C,b - C_i,v,b) - PS_i(C_i,v,u - C_i,isf,u)
dA_i,isf/dt = PS_i(C_i,v,u - C_i,isf,u) - CLuptake,i C_i,isf,u
              + CLreturn,i C_i,cell,u
dA_i,cell/dt = CLuptake,i C_i,isf,u - CLreturn,i C_i,cell,u
               - CLmet,i C_i,cell,u

Central amount receives the negative vascular inflow/outflow accounting and all eliminated material is routed to an explicit metabolite or irreversible sink. Use blood:plasma partition Rb,p consistently: C_b=Rbp C_p. The central equation in code must be generated from the same flux ledger as peripheral equations so that total drug mass is conserved in the absence of input and elimination.

For a well-stirred liver alternative:
CL_H = Q_H * fu,b * CLint,H / (Q_H + fu,b * CLint,H)
and hepatic elimination flux = CL_H * C_C,b. If liver is explicit in the PS topology, do not additionally apply CL_H unless it represents a separately modeled intracellular metabolic sink.

Renal elimination can be represented as CL_R C_C,u [µmol/d] with CL_R [L/d], or by filtration + secretion + reabsorption submodels. State which is used. For nonlinear saturable metabolism:
v_met = Vmax * C_cell,u / (Km + C_cell,u), with Vmax [µmol/d], Km [µmol/L].

### 1.3 Binding, transport, and administration

- Linear binding: C_u=fu*C_total, 0<fu≤1.
- Reversible tissue binding, if needed: dB_i/dt = kon C_u(Bmax-B_i)-koff B_i; units must make each term amount/d.
- Saturable transporter: J=Vmax,tr*C_u/(Km,tr+C_u), Vmax,tr [µmol/d].
- Input(t) is an explicit mass/time function; infusion and bolus are separate event types. Bolus jumps are implemented as event updates, not approximated by arbitrarily large rates.
- Dose is not inferred, optimized, or recommended by this research model.

### 1.4 Numerical invariants

1. Nonnegative amounts and cell counts; use positivity-preserving integration or event-safe tolerances, not silent clipping.
2. Drug mass balance residual: input minus eliminated minus change in total modeled drug amount; normalized residual target ≤1e-6 for deterministic test fixtures.
3. Zero input + zero initial amount gives identically zero drug states.
4. With all exchange clearances zero, each compartment amount is constant.
5. Every state derivative has dimensional consistency.
6. Parameter values are immutable within a simulation unless represented as explicit time-varying covariates.

## 2. Disease layer A — tumor growth, perfusion, penetration, resistance

### 2.1 State vector

- V(t): viable tumor volume [cm³]
- N(t): necrotic volume [cm³]
- C_T,v(t), C_T,isf(t), C_T,cell(t): tumor vascular, interstitial, intracellular unbound drug concentrations [µmol/L], coupled to PBPK amounts (preferred implementation stores amounts)
- f_v(t): perfused vascular fraction [dimensionless, 0–1]
- R(t): resistant viable fraction [dimensionless, 0–1]
- Optional H(t): hypoxic viable fraction [dimensionless, 0–1]

### 2.2 Growth and carrying capacity

Use a Gompertz baseline:
dV/dt = r_G V ln(K/V) - k_D(C_T,cell,u) (1-R) V - k_R,kill(C_T,cell,u) R V
where r_G [1/d], K [cm³], and kill rates [1/d]. Guard V=0 as an absorbing boundary; do not evaluate ln(K/V) at zero. A logistic alternative may be selected before fitting:
dV/dt = r V(1-V/K) - kill(V,C) .
Do not fit both growth laws simultaneously without model-selection evidence.

Drug effect may use an Emax/Hill exposure response:
k_D = kmax * C^h/(EC50^h + C^h)
where kmax [1/d], EC50 [µmol/L], h dimensionless. EC50 is an in-vitro/in-vivo calibrated model parameter, not a dosing target.

Necrotic compartment:
dN/dt = k_nec V - k_clear,N N
with k_nec, k_clear,N [1/d]. If imaging volume is total lesion, predicted lesion volume is V+N+stroma; do not compare viable-only state to total-volume measurements.

### 2.3 Tumor perfusion and penetration

Perfused fraction dynamics:
df_v/dt = k_v,rec(f_v,0-f_v) - k_v,loss * H * f_v
where k_v,rec and k_v,loss [1/d], baseline f_v,0 dimensionless. Constrain f_v with a bounded parameterization (e.g. logistic transform) rather than post-step clipping.

Tumor PS may depend on perfused fraction and viable burden:
PS_T(t) = PS_T,0 * (f_v/f_v,0)^α * exp(-β_V V)
PS_T,0 [L/d], α dimensionless, β_V [cm⁻³]. This is a phenomenological form; require perfusion/imaging evidence before estimating α and β_V.

For explicit interstitial transport:
dA_T,isf/dt = PS_T(C_T,v,u-C_T,isf,u) - CL_T,uptake C_T,isf,u
              + CL_T,return C_T,cell,u
dA_T,cell/dt = CL_T,uptake C_T,isf,u - CL_T,return C_T,cell,u
                - CL_T,met C_T,cell,u
with clearances [L/d]. If spatial penetration matters, replace the lumped ISF with a radial reaction-diffusion model:
∂C/∂t = D_eff (1/r²)∂/∂r(r²∂C/∂r) - k_cons C
for 0<r<R_tumor [cm], D_eff [cm²/d], k_cons [1/d]; center symmetry ∂C/∂r|r=0=0 and vascular boundary flux -D_eff ∂C/∂r|R = P_eff(C_v-C_surf). This PDE is a separate fidelity tier, not interchangeable with the well-mixed compartment.

### 2.4 Acquired resistance

Two-population switching model:
dR/dt = k_sens→res(C) (1-R) - k_res→sens R
where transition rates [1/d]. A parsimonious exposure-dependent selection form is
k_sens→res(C)=k_ind + k_sel * C^m/(EC50,res^m+C^m).
For evolutionary selection with differential growth:
dV_S/dt = [g_S(V)-k_D(C)]V_S - μ_SR V_S + μ_RS V_R
dV_R/dt = [g_R(V)-k_R,kill(C)]V_R + μ_SR V_S - μ_RS V_R
and V=V_S+V_R. Mutation/switching μ [1/d]. Prefer this explicit population model when longitudinal clonal data exist; otherwise use R fraction and label it phenomenological.

### 2.5 Initial parameter registry (priors, not universal constants)

| Parameter | Symbol | Unit | Initial modeling treatment |
|---|---:|---|---|
| Baseline growth | r_G | d⁻¹ | Positive log-scale prior; estimate from untreated longitudinal imaging |
| Carrying capacity | K | cm³ | Weakly informed positive prior; profile likelihood required |
| Baseline tumor PS | PS_T,0 | L/d | Tissue-specific prior from tracer/perfusion data |
| Perfused fraction | f_v,0 | 1 | Bounded [0,1]; imaging-derived |
| Effective diffusivity | D_eff | cm²/d | Literature-informed prior; sensitivity analysis mandatory |
| Cellular uptake/return | CL_T,uptake / CL_T,return | L/d | Nonnegative; estimate only with tumor exposure data |
| Maximal kill | kmax | d⁻¹ | Nonnegative; fit only with exposure + response data |
| Potency scale | EC50 | µmol/L | Positive; assay- and context-specific |
| Hill coefficient | h | 1 | Positive; regularized, avoid unconstrained overfit |
| Resistance induction | k_ind, k_sel | d⁻¹ | Nonnegative; require serial molecular evidence |
| Resistant reversal | k_res→sens | d⁻¹ | Nonnegative; require longitudinal evidence |

No numeric point estimates are supplied because the model is drug-, tumor-, species-, and assay-dependent. Store prior distributions and evidence rather than fabricating universal values.

## 3. Disease layer B — HCV viral dynamics and treatment response

This is a mechanistic viral-dynamics layer coupled to hepatic exposure. HCV is modeled in a liver target-cell compartment; systemic drug concentration may modulate viral production and/or infection rates through explicitly declared efficacy functions. The model does not select antiviral agents or treatment regimens.

### 3.1 State vector

- T: uninfected susceptible hepatocytes [cells]
- I: productively infected hepatocytes [cells]
- V: circulating HCV RNA concentration [copies/mL] or [IU/mL]
- Optional E: effector response [cells or normalized activity]
- Optional D_H: damaged hepatocyte pool [cells]

V units must be fixed per dataset; copies and IU cannot be pooled without assay-specific calibration.

### 3.2 Core target-cell limited model

dT/dt = s_T - d_T T - β(1-ε_inf) V T
dI/dt = β(1-ε_inf) V T - δ I
dV/dt = p(1-ε_prod) I - c V

Parameter units:
- s_T [cells/d]
- d_T, δ, c [d⁻¹]
- β [mL/(copies·d)] when V is copies/mL; use corresponding IU units if V is IU/mL
- p [copies/(mL·cell·d)] under the stated concentration convention
- ε_inf, ε_prod dimensionless in [0,1], bounded and separately interpretable.

If the liver PBPK compartment is spatially resolved, replace T and I with liver tissue totals and use V_L as liver-local viral burden with an explicit liver-plasma exchange relation. Do not couple plasma V directly to liver-local concentrations without a unit-consistent mapping.

### 3.3 Drug exposure-to-efficacy link

For research experiments only, use bounded Emax functions driven by unbound hepatic intracellular concentration C_H,cell,u:
ε_prod(C)=εmax,prod C^h/(EC50,prod^h+C^h)
ε_inf(C)=εmax,inf C^h/(EC50,inf^h+C^h)
where EC50 [µmol/L], h dimensionless, εmax∈[0,1]. Set either mechanism to zero if unsupported by the candidate's assay evidence. Avoid fitting both mechanisms when the data cannot identify them; compare nested models using information criteria and predictive validation.

Optional pharmacodynamic delay:
dε/dt = k_on,ε ε_ss(C)-k_off,ε ε
with k_on,ε and k_off,ε [d⁻¹]. This is a phenomenological turnover state; it is not a drug concentration compartment.

### 3.4 Hepatocyte turnover and injury extension

If observed hepatocyte depletion/recovery is in scope:
dT/dt = s_T(t) - d_T T - β(1-ε_inf)VT + ρ_T D_H
dI/dt = β(1-ε_inf)VT - δ I - k_IH I
dD_H/dt = k_IH I - ρ_T D_H - d_D D_H
where k_IH, ρ_T, d_D [d⁻¹]. This optional extension must be supported by longitudinal injury/turnover markers; otherwise retain the core 3-state model.

### 3.5 Parameter registry

| Parameter | Unit | Constraints / provenance |
|---|---|---|
| s_T | cells/d | Positive; hepatocyte turnover study or fitted baseline |
| d_T | d⁻¹ | Positive; uninfected hepatocyte turnover source |
| β | mL/(copies·d) | Positive; infection assay or published strain-specific estimate |
| δ | d⁻¹ | Positive; infected-cell loss estimate |
| p | copies/(mL·cell·d) | Positive; viral production estimate |
| c | d⁻¹ | Positive; plasma RNA clearance estimate |
| εmax,prod / εmax,inf | 1 | [0,1]; mechanism-specific assay evidence |
| EC50,prod / EC50,inf | µmol/L | Positive; assay-specific exposure-response evidence |
| h | 1 | Positive; regularized, dimensionless |
| k_on,ε / k_off,ε | d⁻¹ | Positive; only if delay model is identifiable |

### 3.6 Required HCV diagnostics

- Baseline equilibrium and reproduction-number consistency: for the simple model, R0 = β p T0/(c δ), with T0=s_T/d_T, under the stated scaling. Check that dimensions cancel.
- Treatment response must be monotone in efficacy under otherwise fixed parameters.
- With ε_inf=ε_prod=0, treated and untreated trajectories must coincide.
- With ε_prod=1, viral production term is zero; residual RNA decays at rate c in the core model once source production is absent.
- With ε_inf=1 alone, new infection is blocked; existing infected cells and RNA clear according to δ and c.
- Fit to log viral load only with an explicit observation model and assay lower limit; censored values are not zero.

## 4. Disease layer C — telomere attrition, telomerase, senescence

This module is a cell-population aging/replicative-history model. It is not a cancer-risk estimator or a biological-age test.

### 4.1 State vector

- L_j: telomere length in cell lineage j [kb]
- n_j: cumulative divisions [divisions/cell]
- τ_j: telomerase activity [dimensionless normalized activity or assay-specific units]
- S_j: senescent fraction [0,1]
- P_j: proliferating cell count [cells]
- Optional Q_j: quiescent cell count [cells]

### 4.2 Division-linked shortening

At the single-lineage level, for continuous expected division count n:
dL/dt = -s_div * d n/dt + k_tel * τ * g(L) - k_ox
where:
- s_div [kb/division] is mean loss per division;
- dn/dt [divisions/(cell·d)] is lineage division rate;
- k_tel [kb/d] is maximal telomerase-associated extension rate;
- τ is dimensionless normalized telomerase activity;
- g(L) is a declared saturating factor, e.g. L/(K_tel+L), K_tel [kb];
- k_ox [kb/d] is optional oxidative/stress-associated shortening.

Cumulative division state:
dn/dt = λ_div(t) [d⁻¹], with n dimensionless count. For stochastic lineage models, implement discrete division events with a per-division decrement distribution rather than treating every cell as having the population mean.

Telomerase activity dynamics (optional):
dτ/dt = k_τ,ind u_τ(t)(1-τ) - k_τ,dec τ
where k_τ,ind and k_τ,dec [d⁻¹], u_τ is a dimensionless declared regulatory input in [0,1]. This input is an experimental covariate, not a therapeutic instruction.

### 4.3 Senescence threshold and population transition

Use a soft threshold to avoid numerical discontinuity:
h_sen(L)=1/[1+exp((L-L_crit)/w_L)]
where L_crit [kb] and w_L [kb]. The senescence transition rate is k_sen,max h_sen(L) [d⁻¹]. Reversible escape should default to zero unless direct evidence supports it.

Population states:
dP/dt = (λ_div - d_P - k_sen,max h_sen(L))P
dS/dt = k_sen,max h_sen(L)P - d_S S
where P,S [cells], λ_div, d_P, k_sen,max, d_S [d⁻¹]. If a quiescent compartment is needed:
dQ/dt = k_PQ P - k_QP Q - d_Q Q
with k_PQ, k_QP, d_Q [d⁻¹]. Division rate must be adjusted so that quiescent cells do not accrue divisions.

For heterogeneous populations, track a distribution over L (structured population PDE or particle/agent simulation) rather than applying one mean L to all cells. Report distribution quantiles and senescent fraction; a mean-only model can conceal short-telomere tails.

### 4.4 Parameter registry

| Parameter | Unit | Constraints / evidence |
|---|---|---|
| s_div | kb/division | Positive; cell-type and assay-specific longitudinal data |
| λ_div | d⁻¹ | Nonnegative; lineage/proliferation measurements |
| k_tel | kb/d | Nonnegative; calibrated telomerase perturbation data |
| τ | 1 or assay unit | Explicit normalization and assay provenance |
| K_tel | kb | Positive; only if saturation is supported |
| k_ox | kb/d | Nonnegative; include only with oxidative stress evidence |
| L_crit | kb | Positive; cell-type/assay-specific senescence association |
| w_L | kb | Positive; threshold smoothness, estimated with regularization |
| k_sen,max | d⁻¹ | Nonnegative; longitudinal senescence transitions |
| d_S | d⁻¹ | Nonnegative; senescent-cell clearance estimate |

### 4.5 Required telomere diagnostics

- With λ_div=0, k_tel=0, and k_ox=0, L is constant.
- With constant λ_div and no telomerase/stress terms, L(t)=L0-s_div λ_div t.
- For discrete division implementation, each division event applies a decrement drawn from the declared distribution; expected decrement matches s_div.
- h_sen(L) is bounded [0,1], monotonically increases as L decreases, and has midpoint L=L_crit.
- Population conservation is checked when all birth/death/senescence fluxes are disabled.
- Report sensitivity to threshold width and measurement error; do not interpret L_crit as a universal biological cutoff.

## 5. Coupling and multi-scale/fractal execution contract

“Fractal” is implemented as scale-consistent modular decomposition, not a claim that biological systems are mathematically self-similar. Each scale uses the same state/parameter/flux interfaces and conservation rules, while its parameters and spatial resolution remain scale-specific.

| Scale | Computational representation | Allowed responsibility |
|---|---|---|
| Quantum / molecular | Binding/transport reaction events or coarse-grained rates | Derive or constrain molecular rate constants; no unvalidated quantum advantage claims |
| Nano | Drug-protein / particle / membrane interaction submodel | Effective binding, partition, diffusivity priors |
| Micro | Cell, sinusoid, tumor microregion, viral interaction | Local exposure and disease-state transitions |
| Cell | Intracellular PK, infection, telomere lineage state | Cell-specific amounts, rates, division history |
| Macro | Organ and whole-body PBPK + population outcomes | Mass balance, organ flows, aggregate disease trajectories |

Each child worker must receive a versioned contract: state schema, units, parameter schema, conservation invariants, allowed inputs/outputs, uncertainty representation, and validation tests. Child outputs are proposals with provenance; they cannot silently overwrite parent parameters. Parent aggregation must preserve units and uncertainty, and must not average incompatible scales or populations.

Coupling rules:
1. PBPK supplies unbound local exposure to tumor/HCV PD layers.
2. Tumor burden may feed back on perfusion only through declared equations and measured covariates.
3. HCV disease states may influence liver function only through a separately parameterized injury/function module; no implicit hepatic clearance adjustment.
4. Telomere state does not alter tumor or HCV states unless an explicit, independently validated coupling hypothesis is enabled.
5. Every coupling is feature-flagged and ablation-tested against uncoupled baselines.

## 6. Solver and implementation strategy

### 6.1 ODE solver

- Default: adaptive implicit BDF (e.g. CVODE BDF or SciPy solve_ivp BDF) for stiff coupled PK/PD systems.
- Cross-check: Radau IIA on representative fixtures; explicit RK45 only for demonstrated non-stiff subsets.
- Relative tolerance starting point: 1e-8; component-wise absolute tolerances scaled to state units and expected magnitudes. Never use one arbitrary absolute tolerance across µmol, cells, kb, and viral concentration.
- Maximum step: constrained around input events and observation windows; use exact event splitting at bolus/infusion changes.
- Jacobian: analytic or automatic differentiation preferred; sparse structure exposed. Record solver/version, tolerances, Jacobian mode, and convergence diagnostics.
- Positivity: use positivity-preserving method or controlled state transformation where justified. Any projection must be logged and quantified; frequent projection is a model failure, not a fix.
- PDE tumor-penetration tier: method of lines with conservative finite volumes, implicit BDF, mesh refinement study, and boundary-flux mass conservation.
- Stochastic lineage / clonal models: seeded reproducible event simulation; convergence assessed over independent seeds and ensemble size.

### 6.2 Reproducibility record

Every run emits immutable metadata: model semantic version, Git commit SHA, parameter-set ID and hash, data snapshot hash, source citations/DOIs, unit schema version, solver and library versions, tolerances, random seed, start/end time, event schedule, platform, and validation report ID.

## 7. Uncertainty, sensitivity, identifiability

### 7.1 Uncertainty propagation

- Parameter uncertainty: distributions with source, population, assay, and confidence level; distinguish epistemic from biological variability.
- Observation uncertainty: assay error model, censoring, imaging segmentation error, and batch effects.
- Propagation: Latin hypercube or Sobol quasi-random sampling for deterministic ODEs; hierarchical Bayesian posterior predictive simulation when data and computational budget support it.
- Report median, 50% and 95% intervals, and probability of numerical/structural failure. Never report only a best-fit curve.

### 7.2 Sensitivity

- Global: Sobol first-order and total-order indices on predeclared scalar outputs (AUC, peak exposure, tumor viable volume at fixed horizon, HCV log-RNA slope, senescent fraction).
- Local: normalized finite-difference or automatic-differentiation elasticities, with perturbation size and parameter scaling documented.
- Screening: Morris elementary effects for high-dimensional parameter sets.
- Correlation/confounding: profile likelihood, posterior correlation, and practical-identifiability diagnostics. Sensitivity is not identifiability.
- Robustness: repeat under alternate plausible structural models (Gompertz vs logistic; lumped vs spatial tumor; HCV infection-only vs production-only vs dual mechanism; homogeneous vs heterogeneous telomeres).

### 7.3 Minimum reporting

Include parameter prior/posterior, sensitivity rank and uncertainty, parameter correlation, predictive intervals, residual plots, held-out performance, and all failed runs. Do not suppress parameter sets that fail numerical or biological constraints.

## 8. Data provenance and governance requirements

Every datum and parameter must have:
- source type: peer-reviewed article, public repository, assay, imaging, preclinical experiment, or synthetic fixture;
- DOI/PMID/URL or immutable dataset accession and retrieval date;
- species, strain/genotype, tissue, cell type, disease stage, assay platform, units, sample size, and inclusion criteria where available;
- raw/processed designation, transformation steps, calibration method, missingness and censoring rules;
- licensing/consent and de-identification status; no patient-identifiable records in test fixtures;
- provenance link from observation → preprocessing → parameter estimate → model version → simulation result.

Do not pool incompatible species, HCV genotypes, assay units, drug formulations, tumor histologies, or telomere assays without explicit hierarchical effects and validation. Synthetic data must be clearly labeled synthetic and must never be presented as empirical validation. Data provenance failures block release.

## 9. Validation and test plan

Validation is staged; passing software tests does not establish biological validity.

### 9.1 Software verification (unit/property tests)

- Dimensional-analysis test for every flux and derivative.
- Drug mass conservation across central, organ vascular, ISF, cellular, metabolite, and sink states.
- Positivity and boundedness under stress fixtures and event discontinuities.
- Zero-input, zero-clearance, and zero-coupling limiting cases.
- Analytic one-compartment PK comparison; convergence against closed-form solutions.
- HCV baseline equilibrium and R0 dimensional consistency.
- Tumor no-drug growth comparison to chosen analytic growth law.
- Telomere linear-shortening closed-form comparison.
- Deterministic replay: same commit, seed, inputs, and environment → same result within declared numerical tolerance.
- Solver cross-validation BDF vs Radau; tolerance and mesh refinement convergence.
- Parameter schema rejects missing units, invalid bounds, unknown state names, and unprovenanced values.

### 9.2 Model validation (biology/data)

- PBPK: compare organ/plasma concentration-time profiles, AUC, Cmax, terminal slope, and tissue partitioning against independent datasets; validate across species only with explicit scaling assumptions.
- Tumor: validate perfusion and spatial exposure independently of tumor response; then validate viable/necrotic burden and resistance trajectories on held-out experiments.
- HCV: fit viral-load trajectories and infected-cell proxies; validate early decline and later-phase behavior on independent cohorts/experiments with assay censoring modeled.
- Telomere: validate longitudinal telomere distributions and senescent fractions in the same cell type and assay platform; avoid cross-assay absolute threshold claims.
- External validation must be temporally or institutionally separated where feasible; report domain shift.

### 9.3 Acceptance gates

- G0 schema: all states/parameters typed, unit-checked, provenance-complete.
- G1 numerics: mass balance, positivity, solver convergence, reproducibility pass.
- G2 structural: limiting-case and ablation tests pass; no hidden feedbacks.
- G3 calibration: parameter identifiability assessed; no unsupported parameter precision.
- G4 predictive: prespecified held-out metrics and uncertainty coverage meet thresholds defined before evaluation.
- G5 independent review: Muse verification checklist completed; domain reviewer signs off; Zach approval required before any merge.
- Any failed gate blocks promotion. Do not convert missing evidence into a pass.

## 10. Evidence artifact naming

Store generated evidence under:
`evidence/pbpk-disease-layers/<model-semver>/<run-id>/`

Required artifacts:
- `manifest.json` — commit, model version, parameter/data hashes, solver metadata, environment.
- `parameter-provenance.csv` — parameter, value/distribution, unit, source ID, evidence grade, context.
- `unit-audit.json` — dimensional checks and failures.
- `mass-balance.csv` — per-timepoint input, body amount, elimination, residual.
- `solver-convergence.json` — tolerance/solver comparisons, status, wall time.
- `uncertainty-summary.json` — distributions, intervals, failed samples.
- `sensitivity-sobol.csv` — first/total order indices and confidence intervals.
- `identifiability.json` — profile likelihood/posterior diagnostics.
- `validation-report.md` — prespecified endpoints, train/test split, metrics, residuals, deviations.
- `run.log` — warnings, rejected samples, solver failures; append-only.

No evidence artifact may contain PHI or direct identifiers. Hash source datasets and retain access-controlled source manifests separately.

## 11. Muse verification checklist

Muse is the independent verifier; it must inspect the branch and evidence, not edit/merge on behalf of the author.

- [ ] Branch is exactly `feat/w2-3-pbpk-disease-layers`; no changes on `main`.
- [ ] Shared scaffold uses one exchange topology per organ and a single flux ledger.
- [ ] Every state, parameter, input, and output has units and bounds.
- [ ] Drug mass balance closes; no duplicated hepatic clearance or exchange terms.
- [ ] Tumor: growth law, perfusion, penetration, viable/necrotic burden, and resistance are separately testable.
- [ ] HCV: T/I/V units consistent; β and p dimensions verified; assay censoring handled; mechanism ablations pass.
- [ ] Telomere: division-linked shortening, telomerase, threshold smoothness, and heterogeneous-tail limitations documented.
- [ ] Scale hierarchy uses explicit interfaces and does not claim literal fractal biological invariance.
- [ ] BDF/Radau cross-check, event handling, positivity, and convergence evidence reviewed.
- [ ] Uncertainty, global sensitivity, identifiability, and alternate-structure analyses included.
- [ ] Provenance complete; synthetic data labeled; licensing and privacy checked.
- [ ] All failed tests and excluded data retained in evidence.
- [ ] No clinical dosing, treatment, diagnosis, or patient-level recommendation outputs.
- [ ] Acceptance gates G0–G5 assessed with evidence links.
- [ ] Return pass/fail with exact file/line references and reproducible commands; no merge.

## 12. Governance and release status

This branch contains a model design specification, not a validated executable or clinically qualified model. Implementation and empirical validation remain separate work items. GPT may combine branch artifacts; Muse independently verifies; Zach approves. **No merge to `main` without explicit Zach approval.**


## 13. Executable implementation status (2026-12-14)

The research implementation now lives in `pbpk/models.py`, with package guidance in `pbpk/README.md` and numerical tests in `tests/test_models.py`.

- Shared PBPK state: central amount plus liver and tumor vascular, interstitial, and intracellular amounts.
- Disease solvers: `solve_tumor`, `solve_hcv`, `solve_telomere`.
- Integrated solver: `solve_hybrid` (18 ODE states; liver intracellular exposure drives HCV PD, tumor intracellular exposure drives tumor PD; telomere remains uncoupled).
- Solvers: SciPy BDF and Radau.
- Local software verification: 11 tests passed, 0 failed. See `evidence/pbpk-disease-layers/0.1.0/local-run-2026-12-14/validation-report.md`.
- Remote CI: first run exposed the repository's pre-existing root dependency file issue; the workflow now installs isolated PBPK requirements from `requirements-pbpk.txt`. A successful rerun is not yet confirmed.
- Parameter distributions, automated dimensional analysis, identifiability, empirical calibration, and held-out biological validation remain outstanding.

This is an executable research scaffold, not a validated clinical model. No clinical recommendations, diagnosis, treatment selection, or dosing are supported.


## 14. Dynamic tumor perfusion implementation

The additional module `pbpk/perfusion.py` implements a perfusion-enabled 19-state hybrid ODE. The tumor perfused fraction is an explicit state with recovery and hypoxia-associated loss. Its ratio to baseline scales tumor blood flow and vascular-to-interstitial permeability-surface area in the shared PBPK flux system. The module preserves the original 18-state hybrid solver as a baseline. Local tests include a hypoxia/perfusion response fixture; empirical validation remains outstanding.


## 15. Remote software verification result

GitHub Actions run `49404067130` (run #41) passed on source commit `42951d30cd61fdad4348c20640f50e8d65c8353f`. The isolated PBPK workflow installed its dependencies and ran all 12 PBPK tests successfully on Python 3.11.18, NumPy 2.4.6, and SciPy 1.17.1. This establishes software test success only; it does not establish empirical or clinical validity.
