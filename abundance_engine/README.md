# HeavenzFire Abundance Engine v0.2

A deterministic decision-support engine for examining how declared supply can be distributed across declared demands. It provides weighted max-min water filling, supply-frontier sweeps, and reproducible uncertainty/policy-sensitivity analysis.

## Run

From the repository root with Python 3.12+ (standard library only):

    python -m abundance_engine.run --scenario examples/abundance-engine-baseline.json --output artifacts/abundance-engine-baseline.json
    python -m unittest tests.test_abundance_engine tests.test_abundance_uncertainty -v

Uncertainty analysis is currently exposed as a Python API:

    from abundance_engine import analyze_uncertainty
    result = analyze_uncertainty(scenario, samples=5000, seed=2026)

Add an optional `uncertainty` object to a scenario:

    {
      "supply_relative": 0.10,
      "demand_relative": 0.05,
      "weight_relative": 0.10
    }

These are symmetric relative bounds. A value of 0.10 means a sampled value lies between 90% and 110% of its declared nominal value. The engine uses seeded, independent uniform draws and reports means, population standard deviations, 5th/50th/95th percentiles, and modeled full-service frequencies.

## Model

Each recipient declares non-negative demand and a positive allocation weight. The allocator progressively raises a common allocation level; each recipient receives the lesser of its demand and its weight times that level. Recipients whose demand caps are reached leave the active set. The process stops when declared supply is exhausted or all demands are met.

The deterministic allocator reports supply, demand, allocated quantity, unmet demand, unused supply, coverage, and recipient-level service fractions. A supply sweep repeats the calculation across explicitly declared supply multipliers.

The uncertainty analyzer perturbs declared supply, demand, and (optionally) policy weights within caller-specified relative ranges. It is reproducible for a fixed input, sample count, and seed. Weight perturbation is a policy-sensitivity stress test, not measurement uncertainty.

## Boundaries and interpretation

- The example uses synthetic resource units; it is not a measurement or forecast.
- The uncertainty analyzer's modeled frequencies are conditional on the declared ranges, independent-uniform assumptions, and seed. They are not empirical probabilities or forecasts.
- Correlations between supply, demand, and recipients are not modeled.
- One fungible resource is modeled at a time. Transport networks, storage, time, prices, substitution, and real-world constraints are not modeled.
- Weights are explicit policy inputs. The engine does not decide who deserves priority and must not silently set weights for real communities.
- No personal data, external services, sensors, or infrastructure controls are used.
- Decision support only; not an autonomous allocator, public-utility controller, financial model, or emergency system.
- Before real use, define units and provenance, validate input data, review allocation policy with affected stakeholders, conduct independent tests, and keep a human accountable for every decision.

## Next gates

1. Independent reference implementation and randomized/property-based invariant tests.
2. Correlation-aware and empirically calibrated uncertainty models, only when supported by field data.
3. Benchmarks on representative, permissioned datasets with provenance.
4. Human-factors and domain-expert review before any decision-support pilot.
