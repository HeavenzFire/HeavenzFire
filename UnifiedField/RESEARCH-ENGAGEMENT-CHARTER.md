# Research Engagement Charter

**Status:** Proposed operating standard  
**Owner:** HeavenzFire / UnifiedField  
**Created:** 2026-12-11  
**Applies to:** Scientific models, simulation experiments, AI-assisted research, agent orchestration, and Sophia-facing scientific visualizations.

## Mission

Build a reproducible, independently reviewable research and engineering platform. The goal is not to maximize agent count, output volume, or rhetorical claims. The goal is to produce results that survive attempts to falsify them.

The UnifiedField is an integration and evidence architecture. It is not itself a physical unified-field theory, quantum computer, or proof of new physics.

## Rules of engagement

### 1. Truth labels are mandatory

Every claim, component, and result must use an explicit status:

- **PROPOSED** — idea or design not yet implemented.
- **IMPLEMENTED** — code exists; execution not yet demonstrated.
- **UNIT_TESTED** — specified software tests pass.
- **NUMERICALLY_CHECKED** — numerical properties checked against known analytical or manufactured solutions.
- **REPRODUCED** — a published result or supplied reference result reproduced with traceable inputs and method.
- **INDEPENDENTLY_VALIDATED** — predictions evaluated against data not used for fitting, calibration, or model selection, with predeclared criteria.
- **INTEGRATION_VERIFIED** — a defined cross-component path passed an end-to-end test.
- **CLINICALLY/OPERATIONALLY QUALIFIED** — only after a separate domain-specific governance and regulatory process; never inferred from software tests.

Do not collapse these labels into a generic "passed" or "validated".

### 2. Experiment protocol

Before running an experiment, record:

1. Experiment ID and version.
2. Falsifiable question or hypothesis.
3. Model and code commit SHA.
4. Dataset source, license, version, and SHA-256.
5. Parameters, units, initial/boundary conditions, solver, tolerances, and random seeds.
6. Baselines and competing explanations.
7. Primary metric(s), acceptance threshold(s), and exclusion rules declared before inspecting results.
8. Repetition count and environment details.
9. Known limitations and safety classification.

After each run, preserve raw output, logs, exit status, environment manifest, and hashes. Never overwrite a failed run; create a new run ID and record the correction.

### 3. Independence and anti-self-confirmation

- A test that checks an implementation against its own equations proves only the tested software property.
- Analytical solutions, manufactured solutions, dimensional analysis, conservation laws, and numerical convergence are separate checks; none alone proves empirical validity.
- Data used for fitting, tuning, or model selection cannot also be presented as an independent validation set.
- A second agent using the same prompt, model, code, and data is not independent validation.
- Independent review must identify its reviewer, model/tool version where applicable, inputs, and conflicts of interest. Human review remains required for consequential conclusions.
- Negative results, failed replications, and metric changes remain in the record.

### 4. Model and data governance

- Preserve source data unchanged. Transformations must be scripted, unit-aware, reversible, and separately hashed.
- Record units at every interface; reject unknown units rather than guessing.
- Separate measured values, fitted parameters, priors, assumptions, and illustrative defaults.
- Track uncertainty and sensitivity; do not report point estimates alone when parameter uncertainty materially affects conclusions.
- Record data licensing and provenance before reuse. Do not scrape around access controls or publisher restrictions.
- Never commit credentials, tokens, personal health information, private datasets, or local absolute paths.

### 5. AI and agent boundaries

- Agents may propose, summarize, generate test cases, critique, and prepare patches.
- Model output is unverified until tests and a named review process establish the specific claim.
- No agent may approve its own work, elevate its own evidence status, or convert a pending task into approved.
- No autonomous merge, release, deployment, purchase, external message, destructive action, or change to security policy.
- Shell execution is limited to reviewed, fixed command profiles and isolated workspaces. No arbitrary model-generated shell commands.
- Network access is denied by default for experiment sandboxes; allowlist specific sources only when required.
- Concurrency is bounded by measured memory/CPU capacity. The local workstation profile begins with one heavy inference or scientific simulation at a time; increase only after resource measurements.
- A role count is not a process count, and a process count is not independent reasoning.

### 6. Safety and domain limits

- PBPK and other biomedical models are research software until independently validated for a defined use. They must not be used for diagnosis, treatment, or individual dosing.
- No personal health data enters public GitHub issues, commits, logs, prompts, or CI artifacts.
- Physical/quantum terminology must be precise. A classical numerical simulation of a quantum equation is not quantum hardware, quantum advantage, or evidence of a new physical theory.
- Human-subject data require appropriate permissions, privacy protections, and ethics review before use.
- Security-sensitive integrations remain loopback/local-first until identity, authentication, authorization, replay protection, key management, logging, and recovery are independently tested.

### 7. Release and change control

- Work on feature branches; do not push experimental changes directly to `main`.
- Every substantive change gets a reviewable diff, tests, and a pull request.
- Protect the default branch and require CI. Require an independent reviewer for high-impact changes.
- Pin dependencies and CI actions to immutable versions or commit SHAs where practical.
- Record rollback steps and preserve a known-good baseline.
- No release may claim a stronger evidence status than its weakest critical dependency.

## Research programme

### Track A — Numerical physics baselines

Start with the 1D quantum harmonic oscillator already in `UnifiedField/quantum/soft_bowl.py`.

- Re-run normalization, energy ordering, analytic spectrum comparison, parameter scaling, and grid-refinement tests.
- Add independent solver cross-checks (e.g. tridiagonal eigensolver versus current dense solver) and domain/grid sensitivity studies.
- Compare against analytical eigenvalues and wavefunctions where feasible.
- Keep claims scoped to numerical correctness for this benchmark. Do not imply experimental validation or quantum advantage.

### Track B — PBPK reference modelling

The local PK-Sim caffeine project is the reference implementation for the current PBPK work. Its local in-sample comparison is not independent validation.

- Preserve the PK-Sim source project and version; record SHA-256 for every input/output.
- Reproduce the published caffeine study only from legitimately obtained source data and a documented model workflow.
- Split calibration and validation subjects before tuning. Keep an untouched validation cohort.
- Predeclare metrics, units, time windows, handling of below-quantification observations, and acceptable error bands.
- Perform sensitivity, uncertainty, and subgroup analyses.
- Export only reviewed, provenance-carrying organ-level outputs to Sophia. Visualizations must display model/version and evidence status.

### Track C — AI research orchestration

Use the existing 16-role DAG and AGQI routing as bounded coordination primitives.

- Roles are logical responsibilities unless distinct processes/models are actually deployed.
- Use independent tools and sources for evidence collection and critique.
- Require task-scoped approval for dispatch and explicit approval for external effects.
- Measure task completion, factual error, citation support, reproducibility, latency, cost, and resource use. Do not use agent count as a quality metric.
- Test denial, abstention, timeout, malformed payload, duplicate delivery, retry, and partial-failure paths.

### Track D — Sophia scientific interface

Sophia is a visualization and interaction layer, not a source of scientific truth.

- Keep the simulation engine separate from the avatar.
- Feed only typed, versioned, unit-bearing outputs with provenance and uncertainty.
- Distinguish measured observations from simulated values and illustrative animation.
- Never let animation imply certainty, causality, or physiological effects not supported by the model.
- Keep the realistic 3D presentation separate from the scientific state model.

## First milestone and release gates

1. Establish a clean repeatable CI baseline for the existing quantum, AGQI, and AgentHive suites.
2. Repeat each deterministic suite three times and compare deterministic experiment outputs.
3. Record the exact commit, runtime versions, dependency versions, and output hashes.
4. Add tests only when they check a defined scientific or software property.
5. Create a separate PBPK independent-validation protocol; do not merge local-only datasets into public CI.
6. Do not label the programme independently validated until the untouched external validation cohort passes the predeclared criteria.

## Decision rule

When evidence is incomplete, the default outcome is **HOLD / REVIEW REQUIRED**, not success. The burden of proof is on the claim, not on the reviewer to disprove it.
