# HeavenzFire Abundance Engine v0.4

A deterministic decision-support engine for examining how declared supply can be distributed across declared demands. It provides weighted max-min water filling, supply-frontier sweeps, reproducible uncertainty/policy-sensitivity analysis, and a three-policy benchmark against proportional-to-demand and capped equal-share allocation.

## Run

From the repository root with Python 3.12+ (standard library only):

    python -m abundance_engine.run --scenario examples/abundance-engine-baseline.json --output artifacts/abundance-engine-baseline.json
    python -m abundance_engine.benchmark --scenario examples/abundance-engine-benchmark.json --output artifacts/abundance-engine-benchmark.json
    python -m unittest tests.test_abundance_engine tests.test_abundance_uncertainty tests.test_abundance_properties tests.test_abundance_benchmarks -v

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

## Model and independent checks

Each recipient declares non-negative demand and a positive allocation weight. The allocator progressively raises a common allocation level; each recipient receives the lesser of its demand and its weight times that level. Recipients whose demand caps are reached leave the active set. The process stops when declared supply is exhausted or all demands are met.

The deterministic allocator reports supply, demand, allocated quantity, unmet demand, unused supply, coverage, and recipient-level service fractions. A supply sweep repeats the calculation across explicitly declared supply multipliers.

The uncertainty analyzer perturbs declared supply, demand, and (optionally) policy weights within caller-specified relative ranges. It is reproducible for a fixed input, sample count, and seed. Weight perturbation is a policy-sensitivity stress test, not measurement uncertainty.

The property-test suite compares randomized allocator cases against a separate bisection-based reference calculation and checks conservation, demand caps, and monotonicity under increased supply. The policy benchmark evaluates weighted max-min water filling, proportional-to-demand, and capped equal-share on exactly the same supply and demand inputs. It reports coverage, unmet demand, minimum and maximum service fractions, and the service-fraction gap. Weighted max-min uses declared weights; proportional-to-demand equalizes each positive-demand recipient's fraction of demand; capped equal-share equalizes absolute allocations among recipients until a demand cap is reached, then redistributes the remainder. These are different fairness objectives, so the output reports trade-offs rather than ranking one as universally superior. Two hundred deterministic randomized scenarios check conservation and demand caps for all three policies. The synthetic benchmark scenario is illustrative only.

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

1. Correlation-aware uncertainty models, only when supported by defensible field data.
2. Benchmark against additional established allocation methods on identical, permissioned datasets; all three current policy comparisons use synthetic inputs.
3. Domain-expert and stakeholder review of allocation policy.
4. Validate with permissioned real-world data before any pilot.
