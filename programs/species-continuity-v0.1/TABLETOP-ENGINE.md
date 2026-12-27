# Synthetic Continuity Tabletop Engine v0.1

## Purpose

Replay a fully specified synthetic scenario so reviewers can inspect how an authored set of disruptions and recovery assumptions changes illustrative domain levels over a bounded sequence of steps.

This is a deterministic calculator over supplied assumptions—not a forecast, causal model, validated resilience metric, or decision-support recommendation.

## Run locally

From the repository root with Python 3.12 or newer:

```powershell
python -m unittest -v tests.test_species_continuity tests.test_species_continuity_tabletop
python tools/species_continuity_tabletop.py programs/species-continuity-v0.1/examples/synthetic-tabletop-scenario.json --output tabletop-report.json
```

The tool uses only the Python standard library. It performs no network access and writes only the requested report file.

## Scenario contract

A scenario must:
- use schema `heavenzfire.species-continuity.tabletop.v0.1`;
- explicitly set `synthetic` to `true`;
- specify 1–120 discrete steps;
- provide exactly the eight supported domain keys;
- provide each domain's initial level, baseline level, recovery rate, and a list of shocks;
- keep levels and recovery rates in the illustrative 0–100 range;
- place each shock within the scenario's step range.

Each shock applies a signed change at its declared step. Values are clamped to 0–100. After step zero, each domain moves toward its own declared baseline by at most its declared recovery rate per step. This is a simple transparent rule, not a model of real-world dynamics.

## Report interpretation

- `illustrative_level` is an authored scenario value, not an observed measurement.
- Levels are domain-specific and must not be compared or aggregated across domains.
- `minimum_level`, `final_level`, and `steps_below_baseline` summarize the replay only.
- `recovery_observed_step` is populated only when the series crosses from below its declared baseline to at-or-above it; otherwise it is null.
- The engine emits no composite score, ranking, probability, forecast, or recommended action.

## Limits and safeguards

The engine rejects scenarios that are not explicitly synthetic, contain unknown fields, omit or add domains, use invalid numeric values, or place shocks outside the defined run. The report carries explicit limitations. The simulator does not validate whether assumptions are plausible, does not ingest real data, and does not authorize any pilot, publication, resource allocation, dispatch, or intervention.

A passing test suite demonstrates software behavior against these defined cases only. It is not field validation, security certification, or evidence of social or ecological impact.
